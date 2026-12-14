import product from './product.js';
import { createMgtRouter } from './routes.js';
import { runAttachmentRetention } from './modules/retention/claim-files.js';
import { runTaskReminders } from './modules/reminders/task-deadlines.js';
import { countActiveEmployees, employeeAuthContext } from './modules/hr-employees/product-hooks.js';
import { createOtpService } from './modules/otp/index.js';
import { createEmployeeLogin } from './modules/employee-sign-in/service.js';

/** Suntek-HRS as the registry sees it: fixed export names, checked by `registry.js`. */
export { product };

/**
 * HRS services: sign-in codes (sent through the shared SMS and WhatsApp senders) and employee
 * sign-in, an HRS sign-in method since plan M5 (decision 3).
 */
export function createServices({ db, config, logger, smsSender, whatsappSender, authService }) {
  const otp = createOtpService({ db, config, sms: smsSender, whatsapp: whatsappSender, logger });
  const employeeLogin = createEmployeeLogin({ db, config, logger, otp, authService });
  return { otp, employeeLogin };
}

/** The staff routes. `deps.authenticate` already checks the HRS subscription (the registry adds it). */
export const createRouter = (deps) => createMgtRouter(deps);

/** Background jobs, run only by a process that serves HRS. */
export const jobs = Object.freeze([
  {
    // Claim evidence files past their retention date (owner decisions 2026-11-22).
    name: 'claim_attachment_retention',
    intervalMs: 60 * 60_000,
    run: ({ db, storage, logger }) => runAttachmentRetention({ db, storage, logger }),
  },
  {
    // Task deadline reminders: the day before and when overdue (idempotent).
    name: 'task_deadline_reminders',
    intervalMs: 60 * 60_000,
    run: ({ db, logger }) => runTaskReminders({ db, logger }),
  },
]);

/** HRS adds the employee record to every signed-in context (C2). */
export const authContext = employeeAuthContext;

/** Numbers for the platform console (C6). */
export const usage = Object.freeze({ employees: countActiveEmployees });
