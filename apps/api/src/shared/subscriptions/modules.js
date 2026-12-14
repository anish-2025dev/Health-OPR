import { AppError } from '../../core/errors.js';
import { PERMISSIONS as P } from '../staff-access/permissions.js';

/**
 * Per-hospital module switches (owner decision D1, 2026-12-07; migration 40).
 *
 * Some modules may only be used by a hospital after a review: nursing records (HMS P6) and
 * consultation notes with prescriptions (HMS P7) wait for a legal/DPDP review, and P7 also for
 * clinical sign-off. A Suntek platform admin turns them on per hospital; **no switch row = off**.
 *
 * While a module is off, its permissions are removed from every signed-in request
 * (`loadAuthContext`), so every route, menu, page and dashboard guarded by them is gone for that
 * hospital at once, and `/auth/me` tells the web app the same. The module's own routes also answer
 * 403 MODULE_DISABLED with a clear message (`requireModule`).
 */
export const GATED_MODULES = Object.freeze({
  nursing: Object.freeze({
    productCode: 'SUNTEK_OPS',
    label: 'Nursing station (vital signs and nursing notes)',
    permissions: Object.freeze([P.NURSING_READ, P.NURSING_RECORD, P.NURSING_MANAGE]),
  }),
  clinical: Object.freeze({
    productCode: 'SUNTEK_OPS',
    label: 'Consultation notes and prescriptions',
    permissions: Object.freeze([
      P.CLINICAL_READ,
      P.CLINICAL_WRITE,
      P.CLINICAL_SIGN,
      P.PRESCRIPTIONS_READ,
    ]),
  }),
});
export const GATED_MODULE_CODES = Object.freeze(Object.keys(GATED_MODULES));

/** { nursing: boolean, clinical: boolean } for the organization (inside its tenant context). */
export async function moduleSwitches(trx, organizationId) {
  const rows = await trx('organization_module_switches')
    .where({ organization_id: organizationId })
    .select('module_code', 'enabled');
  const on = Object.fromEntries(GATED_MODULE_CODES.map((code) => [code, false]));
  for (const r of rows) if (r.module_code in on) on[r.module_code] = r.enabled === true;
  return on;
}

/** The role permissions minus those of the modules that are off. */
export function withoutSwitchedOffModules(permissions, switches) {
  const out = new Set(permissions);
  for (const code of GATED_MODULE_CODES)
    if (!switches?.[code]) for (const p of GATED_MODULES[code].permissions) out.delete(p);
  return out;
}

/** Route guard for a gated module's router (after `authenticate`). */
export function requireModule(code) {
  if (!GATED_MODULES[code]) throw new Error(`unknown gated module ${code}`);
  return (req, res, next) => {
    if (req.auth?.modules?.[code]) return next();
    return next(
      new AppError(
        403,
        'MODULE_DISABLED',
        `${GATED_MODULES[code].label} is not switched on for this hospital. Ask Suntek support.`,
        { details: { module: code } },
      ),
    );
  };
}
