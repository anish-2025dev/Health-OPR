import { randomUUID } from 'node:crypto';
import { AppError, unauthorized } from '../../core/errors.js';
import { withSystem, withTenant } from '../../core/db.js';
import { recordAudit } from '../audit/index.js';
import { activeAssignments, payrollScope, permissionsFor } from '../staff-access/permissions.js';
import { organizationAccess, usedProductCodes } from '../subscriptions/access.js';
import { moduleSwitches, withoutSwitchedOffModules } from '../subscriptions/modules.js';
import { dummyHash, hashPassword, verifyPassword } from './passwords.js';
import { hashToken, newRefreshToken } from './tokens.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
/** A refresh token reused within this window is treated as a parallel-tab race, not theft. */
const REFRESH_RACE_GRACE_MS = 10_000;

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
const invalidInvite = () =>
  new AppError(
    400,
    'INVITE_INVALID',
    'This link has expired or was already used. Ask for a new link.',
  );
const invalidSession = () =>
  new AppError(401, 'INVALID_SESSION', 'Your session has ended. Please sign in again.');

/**
 * Authentication service.
 *
 * "System" lookups (find a user by email, find a session by refresh-token hash) run in withSystem()
 * because the tenant is not known yet. Everything after that runs inside withTenant(), so RLS applies.
 */
export function createAuthService({ db, config, tokens }) {
  const refreshTtlMs = config.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60 * 1000;

  async function issueSession(trx, { user, familyId, meta }) {
    const refreshToken = newRefreshToken();
    const [session] = await trx('auth_sessions')
      .insert({
        organization_id: user.organization_id,
        user_id: user.id,
        family_id: familyId,
        token_hash: hashToken(refreshToken),
        expires_at: new Date(Date.now() + refreshTtlMs),
        user_agent: meta.userAgent?.slice(0, 300) ?? null,
        ip: meta.ip ?? null,
      })
      .returning(['id']);
    const accessToken = await tokens.signAccessToken({
      userId: user.id,
      organizationId: user.organization_id,
      sessionId: session.id,
    });
    return { accessToken, refreshToken, expiresIn: tokens.ttlSeconds };
  }

  /**
   * Keeps at most `limit` active sessions for a user by revoking the oldest ones before a new
   * session starts (owner decision 2026-11-22: employees may have two active sessions; a third
   * successful sign-in ends the oldest). A session is a refresh-token family; it is active while its
   * current token is unrevoked, unrotated and unexpired. Locking the user row serializes concurrent
   * sign-ins, so they can never leave more than `limit` sessions.
   */
  async function enforceSessionLimit(trx, user, limit, meta) {
    await trx('users')
      .where({ organization_id: user.organization_id, id: user.id })
      .forUpdate()
      .first('id');
    const activeFamilies = trx('auth_sessions')
      .where({ organization_id: user.organization_id, user_id: user.id })
      .whereNull('revoked_at')
      .whereNull('rotated_at')
      .where('expires_at', '>', trx.fn.now())
      .select('family_id');
    const families = await trx('auth_sessions')
      .where({ organization_id: user.organization_id, user_id: user.id })
      .whereIn('family_id', activeFamilies)
      .groupBy('family_id')
      .select('family_id', trx.raw('min(created_at) AS started_at'))
      .orderBy('started_at', 'asc');
    const excess = families.slice(0, Math.max(0, families.length - (limit - 1)));
    if (excess.length === 0) return;
    await trx('auth_sessions')
      .where({ organization_id: user.organization_id, user_id: user.id })
      .whereIn(
        'family_id',
        excess.map((f) => f.family_id),
      )
      .whereNull('revoked_at')
      .update({ revoked_at: trx.fn.now(), revoke_reason: 'session_limit' });
    await recordAudit(trx, {
      organizationId: user.organization_id,
      actorUserId: user.id,
      action: 'auth.session_limit_revoked',
      entityType: 'user',
      entityId: user.id,
      ip: meta.ip,
      requestId: meta.requestId,
      metadata: { revokedSessions: excess.length, limit },
    });
  }

  async function revokeFamily(organizationId, familyId, reason) {
    await withTenant(db, organizationId, (trx) =>
      trx('auth_sessions')
        .where({ organization_id: organizationId, family_id: familyId })
        .whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoke_reason: reason }),
    );
  }

  async function findInvite(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) throw invalidInvite();
    // Pre-tenant lookup by token hash, like login.
    const invite = await withSystem(db, (trx) =>
      trx('user_invites as i')
        .join('users as u', 'u.id', 'i.user_id')
        .join('organizations as o', 'o.id', 'i.organization_id')
        .where('i.token_hash', hashToken(token))
        .first(
          'i.*',
          'u.email',
          'u.full_name',
          'u.status as user_status',
          'o.name as organization_name',
          'o.status as organization_status',
        ),
    );
    if (
      !invite ||
      invite.used_at ||
      invite.revoked_at ||
      new Date(invite.expires_at) <= new Date() ||
      invite.user_status !== 'active' ||
      invite.organization_status !== 'active'
    ) {
      throw invalidInvite();
    }
    return invite;
  }

  return {
    /**
     * Starts a new session family for an already-verified user (used by employee OTP sign-in).
     * With `maxSessions`, the oldest active sessions are ended first so at most that many remain.
     */
    async startSession(trx, user, meta, { maxSessions } = {}) {
      if (maxSessions) await enforceSessionLimit(trx, user, maxSessions, meta);
      return issueSession(trx, { user, familyId: randomUUID(), meta });
    },

    /** Who a one-time invite link is for (shown before the person sets a password). */
    async inviteInfo(token) {
      const invite = await findInvite(token);
      return {
        organizationName: invite.organization_name,
        email: invite.email,
        fullName: invite.full_name,
        expiresAt: invite.expires_at,
      };
    },

    /** Sets the password from an invite link, marks the link used and signs the person in. */
    async acceptInvite({ token, password, meta }) {
      // Pre-tenant lookup by token hash, like login; the rest runs in the tenant.
      const invite = await findInvite(token);
      const passwordHash = await hashPassword(password);
      return withTenant(db, invite.organization_id, async (trx) => {
        const used = await trx('user_invites')
          .where({ organization_id: invite.organization_id, id: invite.id })
          .whereNull('used_at')
          .whereNull('revoked_at')
          .update({ used_at: trx.fn.now() });
        if (!used) throw invalidInvite();
        const [user] = await trx('users')
          .where({ organization_id: invite.organization_id, id: invite.user_id })
          .update({
            password_hash: passwordHash,
            must_change_password: false,
            failed_login_count: 0,
            locked_until: null,
            last_login_at: trx.fn.now(),
            updated_at: trx.fn.now(),
          })
          .returning('*');
        // Any other sessions end: the password has just been set.
        await trx('auth_sessions')
          .where({ organization_id: invite.organization_id, user_id: user.id })
          .whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now(), revoke_reason: 'password_set_by_invite' });
        await recordAudit(trx, {
          organizationId: invite.organization_id,
          actorUserId: user.id,
          action: 'auth.invite_accepted',
          entityType: 'user',
          entityId: user.id,
          ip: meta.ip,
          requestId: meta.requestId,
        });
        return issueSession(trx, { user, familyId: randomUUID(), meta });
      });
    },

    async login({ email, password, meta }) {
      // System context: the tenant is not known until we find the user.
      const user = await withSystem(db, (trx) =>
        trx('users as u')
          .join('organizations as o', 'o.id', 'u.organization_id')
          .whereRaw('lower(u.email) = lower(?)', [email])
          .first('u.*', 'o.status as organization_status'),
      );

      if (!user) {
        await verifyPassword(await dummyHash(), password); // equalize timing
        throw invalidCredentials();
      }

      const orgId = user.organization_id;
      const auditBase = {
        organizationId: orgId,
        actorUserId: user.id,
        ip: meta.ip,
        requestId: meta.requestId,
      };

      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        throw new AppError(
          423,
          'ACCOUNT_LOCKED',
          'Too many failed attempts. Try again later or ask an admin to reset your password.',
        );
      }

      const ok = await verifyPassword(user.password_hash, password);
      if (!ok) {
        await withTenant(db, orgId, async (trx) => {
          const failed = user.failed_login_count + 1;
          await trx('users')
            .where({ organization_id: orgId, id: user.id })
            .update({
              failed_login_count: failed,
              locked_until:
                failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
            });
          await recordAudit(trx, {
            ...auditBase,
            action: failed >= MAX_FAILED_LOGINS ? 'auth.account_locked' : 'auth.login_failed',
            entityType: 'user',
            entityId: user.id,
          });
        });
        throw invalidCredentials();
      }

      if (user.status !== 'active' || user.organization_status !== 'active') {
        throw new AppError(
          403,
          'ACCOUNT_DISABLED',
          'This account is not active. Contact your admin.',
        );
      }

      return withTenant(db, orgId, async (trx) => {
        await trx('users')
          .where({ organization_id: orgId, id: user.id })
          .update({ failed_login_count: 0, locked_until: null, last_login_at: trx.fn.now() });
        await recordAudit(trx, {
          ...auditBase,
          action: 'auth.login',
          entityType: 'user',
          entityId: user.id,
        });
        return issueSession(trx, { user, familyId: randomUUID(), meta });
      });
    },

    async refresh({ refreshToken, meta }) {
      if (!refreshToken) throw invalidSession();
      // System context: the refresh token is the only thing identifying the tenant.
      const session = await withSystem(db, (trx) =>
        trx('auth_sessions as s')
          .join('users as u', 'u.id', 's.user_id')
          .join('organizations as o', 'o.id', 's.organization_id')
          .where('s.token_hash', hashToken(refreshToken))
          .first('s.*', 'u.status as user_status', 'o.status as organization_status'),
      );
      if (!session) throw invalidSession();

      const orgId = session.organization_id;
      if (session.revoked_at) throw invalidSession();
      if (session.rotated_at) {
        const sinceRotation = Date.now() - new Date(session.rotated_at).getTime();
        if (sinceRotation <= REFRESH_RACE_GRACE_MS) {
          throw new AppError(401, 'REFRESH_RACE', 'Session was just refreshed. Retry.');
        }
        // An old refresh token was replayed: assume it was stolen and end the whole session family.
        await revokeFamily(orgId, session.family_id, 'refresh_token_reuse');
        await withTenant(db, orgId, (trx) =>
          recordAudit(trx, {
            organizationId: orgId,
            actorUserId: session.user_id,
            action: 'auth.refresh_reuse_detected',
            entityType: 'user',
            entityId: session.user_id,
            ip: meta.ip,
            requestId: meta.requestId,
          }),
        );
        throw invalidSession();
      }
      if (new Date(session.expires_at) <= new Date()) throw invalidSession();
      if (session.user_status !== 'active' || session.organization_status !== 'active') {
        await revokeFamily(orgId, session.family_id, 'account_inactive');
        throw invalidSession();
      }

      return withTenant(db, orgId, async (trx) => {
        const rotated = await trx('auth_sessions')
          .where({ organization_id: orgId, id: session.id })
          .whereNull('rotated_at')
          .whereNull('revoked_at')
          .update({ rotated_at: trx.fn.now() })
          .returning('id');
        if (rotated.length === 0) {
          throw new AppError(401, 'REFRESH_RACE', 'Session was just refreshed. Retry.');
        }
        return issueSession(trx, {
          user: { id: session.user_id, organization_id: orgId },
          familyId: session.family_id,
          meta,
        });
      });
    },

    async logout({ refreshToken, meta }) {
      if (!refreshToken) return;
      const session = await withSystem(db, (trx) =>
        trx('auth_sessions').where('token_hash', hashToken(refreshToken)).first(),
      );
      if (!session) return;
      await revokeFamily(session.organization_id, session.family_id, 'logout');
      await withTenant(db, session.organization_id, (trx) =>
        recordAudit(trx, {
          organizationId: session.organization_id,
          actorUserId: session.user_id,
          action: 'auth.logout',
          entityType: 'user',
          entityId: session.user_id,
          ip: meta.ip,
          requestId: meta.requestId,
        }),
      );
    },

    /** Loads everything authorization needs for one request, or throws 401. */
    async loadAuthContext({ userId, organizationId, sessionId }) {
      return withTenant(db, organizationId, async (trx) => {
        const row = await trx('users as u')
          .join('organizations as o', 'o.id', 'u.organization_id')
          .join('auth_sessions as s', 's.user_id', 'u.id')
          .where({ 'u.organization_id': organizationId, 'u.id': userId, 's.id': sessionId })
          .first(
            'u.id',
            'u.email',
            'u.full_name',
            'u.status',
            'u.must_change_password',
            'o.name as organization_name',
            'o.slug as organization_slug',
            'o.timezone as organization_timezone',
            'o.status as organization_status',
            's.revoked_at',
          );
        if (
          !row ||
          row.revoked_at ||
          row.status !== 'active' ||
          row.organization_status !== 'active'
        ) {
          throw unauthorized();
        }
        const stored = await trx('user_role_assignments')
          .where({ organization_id: organizationId, user_id: userId })
          .select('role_key', 'branch_id');
        // Roles of products the organization does not use grant nothing (R1, decision 12).
        const usedProducts = usedProductCodes(
          await organizationAccess(trx, organizationId),
          config.ENTITLEMENT_MODE ?? 'enforce',
        );
        const assignments = activeAssignments(stored, usedProducts);
        const roleKeys = [...new Set(assignments.map((a) => a.role_key))];
        // Employee profile linked to this login (staff can also be employees).
        const employee = await trx('employees')
          .where({ organization_id: organizationId, user_id: userId })
          .first(
            'id',
            'employee_number',
            'full_name',
            'branch_id',
            'department_id',
            'employment_status',
          );
        const directReports = employee
          ? await trx('employees')
              .where({ organization_id: organizationId, reporting_manager_id: employee.id })
              .whereIn('employment_status', ['active', 'on_notice'])
              .count({ n: '*' })
              .first()
          : { n: 0 };
        const storedKeys = stored.map((a) => a.role_key);
        const employeeOnly = storedKeys.length > 0 && storedKeys.every((r) => r === 'employee');
        if (
          employeeOnly &&
          (!employee || !['active', 'on_notice'].includes(employee.employment_status))
        ) {
          throw unauthorized();
        }
        const allBranches = assignments.some((a) => a.branch_id === null);
        // Modules a hospital may use only after a review (D1): their permissions exist only while on.
        const modules = await moduleSwitches(trx, organizationId);
        return {
          userId,
          organizationId,
          sessionId,
          email: row.email,
          fullName: row.full_name,
          mustChangePassword: row.must_change_password,
          organization: {
            id: organizationId,
            name: row.organization_name,
            slug: row.organization_slug,
            timezone: row.organization_timezone,
          },
          roles: assignments.map((a) => ({ role: a.role_key, branchId: a.branch_id })),
          roleKeys,
          usedProducts: [...usedProducts].sort(),
          permissions: withoutSwitchedOffModules(permissionsFor(roleKeys), modules),
          modules,
          // Q-11: a department manager's task and shift-request scope (their own department).
          departmentScope:
            roleKeys.includes('department_manager') && employee?.department_id
              ? employee.department_id
              : null,
          // null = all branches; otherwise only these branch ids.
          branchIds: allBranches ? null : [...new Set(assignments.map((a) => a.branch_id))],
          // Payroll has its own scope: null (whole organization) only for an owner or admin.
          payrollBranchIds: payrollScope(assignments),
          employee: employee
            ? {
                id: employee.id,
                employeeNumber: employee.employee_number,
                fullName: employee.full_name,
                branchId: employee.branch_id,
                departmentId: employee.department_id ?? null,
                status: employee.employment_status,
                isManager: Number(directReports.n) > 0,
              }
            : null,
        };
      });
    },

    async changePassword(auth, { currentPassword, newPassword }, meta) {
      return withTenant(db, auth.organizationId, async (trx) => {
        const user = await trx('users')
          .where({ organization_id: auth.organizationId, id: auth.userId })
          .first('password_hash');
        if (!(await verifyPassword(user?.password_hash, currentPassword))) {
          throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
        }
        if (currentPassword === newPassword) {
          throw new AppError(400, 'PASSWORD_UNCHANGED', 'Choose a different password');
        }
        await trx('users')
          .where({ organization_id: auth.organizationId, id: auth.userId })
          .update({
            password_hash: await hashPassword(newPassword),
            must_change_password: false,
            updated_at: trx.fn.now(),
          });
        // End every other session; keep the current one.
        const current = await trx('auth_sessions')
          .where({ organization_id: auth.organizationId, id: auth.sessionId })
          .first('family_id');
        await trx('auth_sessions')
          .where({ organization_id: auth.organizationId, user_id: auth.userId })
          .whereNot('family_id', current?.family_id ?? null)
          .whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now(), revoke_reason: 'password_changed' });
        await recordAudit(trx, {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: auth.userId,
          ip: meta.ip,
          requestId: meta.requestId,
        });
      });
    },
  };
}
