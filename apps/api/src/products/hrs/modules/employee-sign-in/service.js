import { AppError } from '../../../../core/errors.js';
import { withTenant } from '../../../../core/db.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { activeOrganizationBySlug } from '../../../../shared/system-lookups.js';
import { productAccess } from '../../../../shared/subscriptions/access.js';
import product from '../../product.js';

/**
 * What to do with the registered device at sign-in: 'register' (none yet), 'touch' (same device:
 * update last seen) or 'switch' (another device: it becomes the registered one). Never refuses.
 */
export function planDeviceRegistration(activeDevice, deviceFingerprint) {
  if (!activeDevice) return 'register';
  return activeDevice.device_fingerprint === deviceFingerprint ? 'touch' : 'switch';
}

/** Owner decision 2026-11-22: at most two active employee sessions; a third sign-in ends the oldest. */
export const MAX_EMPLOYEE_SESSIONS = 2;

const SIGN_IN_STATUSES = ['active', 'on_notice'];

/**
 * Employee sign-in with mobile number + SMS OTP (ADR 0008).
 *
 * The first successful sign-in creates an employee-only user account (no email, no password) and links
 * it to the employee record. Accounts that also hold staff roles must sign in with email + password, so
 * an OTP alone never opens an admin account.
 *
 * An HRS sign-in method (plan M5, decisions 3 and 32): offered only while the organization uses HRS
 * (bought and not cancelled; read-only still signs in) and only by a process that serves HRS. An
 * organization without HRS is refused exactly like an unknown company or number. When entitlement
 * is not enforced (`ENTITLEMENT_MODE` log or off) the HRS check is skipped, as in the staff gate.
 */
export function createEmployeeLogin({ db, config, logger, otp, authService }) {
  const entitlementMode = config?.ENTITLEMENT_MODE ?? 'enforce';

  /** Does the organization use HRS? A product missing from the catalog never does (decision 13). */
  async function usesHrs(trx, organizationId) {
    if (entitlementMode === 'off') return true;
    const access = await productAccess(trx, organizationId, product.code);
    if (!access) logger?.error({ product: product.code }, 'product missing from the catalog');
    if (entitlementMode === 'log') return true;
    return Boolean(access?.visible);
  }

  async function findEmployee(company, mobile) {
    const org = await activeOrganizationBySlug(db, company);
    if (!org) return null;
    const employee = await withTenant(db, org.id, async (trx) => {
      if (!(await usesHrs(trx, org.id))) return null;
      return trx('employees')
        .where({ organization_id: org.id, mobile_e164: mobile })
        .whereIn('employment_status', SIGN_IN_STATUSES)
        .first('id', 'full_name', 'mobile_e164', 'user_id');
    });
    return employee ? { org, employee } : null;
  }

  return {
    /** Always resolves the same way whether or not the number is registered (no enumeration). */
    async requestOtp({ company, mobile, ip }) {
      const found = await findEmployee(company, mobile);
      if (!found) return {};
      const r = await withTenant(db, found.org.id, (trx) =>
        otp.issue(trx, {
          organizationId: found.org.id,
          employeeId: found.employee.id,
          purpose: 'employee_login',
          mobile: found.employee.mobile_e164,
          ip,
          demo: otp.stagingCodeAllowed(found.org.slug, found.employee.mobile_e164),
        }),
      );
      return r.demoCode ? { demoCode: r.demoCode } : {};
    },

    async verifyOtp({ company, mobile, code, deviceFingerprint, deviceLabel, meta }) {
      const found = await findEmployee(company, mobile);
      if (!found) {
        throw new AppError(
          400,
          'OTP_INVALID',
          'The code is incorrect or has expired. Request a new code.',
        );
      }
      const { org, employee } = found;

      return otp.verify(
        { organizationId: org.id, employeeId: employee.id, purpose: 'employee_login', code },
        async (trx) => {
          // Registered device (SRS §3.2), information only. Owner decision 2026-11-22: a different
          // device may sign in (sessions are limited to two instead); it becomes the registered device,
          // the previous one is kept as history and HR sees the change in the audit log.
          if (deviceFingerprint) {
            const activeDevice = await trx('employee_device_registrations')
              .where({ organization_id: org.id, employee_id: employee.id, is_active: true })
              .orderBy('registered_at', 'desc')
              .first();
            const action = planDeviceRegistration(activeDevice, deviceFingerprint);
            if (action === 'touch') {
              await trx('employee_device_registrations')
                .where({ organization_id: org.id, id: activeDevice.id })
                .update({ last_seen_at: trx.fn.now() });
            } else {
              if (action === 'switch') {
                await trx('employee_device_registrations')
                  .where({ organization_id: org.id, employee_id: employee.id, is_active: true })
                  .update({ is_active: false, updated_at: trx.fn.now() });
              }
              await trx('employee_device_registrations').insert({
                organization_id: org.id,
                employee_id: employee.id,
                device_fingerprint: deviceFingerprint,
                device_label: deviceLabel || meta.userAgent || null,
                is_active: true,
                registered_at: trx.fn.now(),
                last_seen_at: trx.fn.now(),
              });
              if (action === 'switch') {
                await recordAudit(trx, {
                  organizationId: org.id,
                  actorUserId: employee.user_id ?? null,
                  action: 'device.changed',
                  entityType: 'employee',
                  entityId: employee.id,
                  ip: meta.ip,
                  requestId: meta.requestId,
                  metadata: { deviceLabel: deviceLabel || null },
                });
              }
            }
          }

          let user;
          if (employee.user_id) {
            user = await trx('users')
              .where({ organization_id: org.id, id: employee.user_id })
              .first();
            const roles = await trx('user_role_assignments')
              .where({ organization_id: org.id, user_id: user.id })
              .pluck('role_key');
            if (roles.some((r) => r !== 'employee')) {
              throw new AppError(
                403,
                'USE_PASSWORD_LOGIN',
                'This person has a staff login. Please sign in with email and password.',
              );
            }
            if (user.status !== 'active') {
              [user] = await trx('users')
                .where({ organization_id: org.id, id: user.id })
                .update({ status: 'active', updated_at: trx.fn.now() })
                .returning('*');
            }
          } else {
            [user] = await trx('users')
              .insert({
                organization_id: org.id,
                email: null,
                password_hash: null,
                full_name: employee.full_name,
                phone_e164: employee.mobile_e164,
              })
              .returning('*');
            await trx('user_role_assignments').insert({
              organization_id: org.id,
              user_id: user.id,
              role_key: 'employee',
              branch_id: null,
            });
            await trx('employees')
              .where({ organization_id: org.id, id: employee.id })
              .update({ user_id: user.id, updated_at: trx.fn.now() });
          }
          await trx('users')
            .where({ organization_id: org.id, id: user.id })
            .update({ last_login_at: trx.fn.now() });
          await recordAudit(trx, {
            organizationId: org.id,
            actorUserId: user.id,
            action: 'auth.employee_login',
            entityType: 'employee',
            entityId: employee.id,
            ip: meta.ip,
            requestId: meta.requestId,
          });
          return authService.startSession(trx, user, meta, {
            maxSessions: MAX_EMPLOYEE_SESSIONS,
          });
        },
      );
    },
  };
}
