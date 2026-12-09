import product from './product.js';
import { createOpsRouter } from '../../modules/ops.routes.js';
import { createNotifier } from '../../modules/notifications/index.js';
import { createWhatsAppProcessor } from '../../modules/whatsapp/routes.js';
import { countActivePatients } from '../../modules/patients/usage.js';

/** Suntek-OPR as the registry sees it: fixed export names, checked by `registry.js`. */
export { product };

/**
 * Services with side effects, built only by a process that serves OPR (finding P12): patient
 * notifications and the WhatsApp message processor.
 */
export const createServices = ({ db, config, whatsappSender, smsSender, logger }) => ({
  notifier: createNotifier({ db, config, whatsapp: whatsappSender, sms: smsSender, logger }),
  whatsappProcessor: createWhatsAppProcessor({ db, config, whatsapp: whatsappSender, logger }),
});

/**
 * The staff routes plus the patient website and the WhatsApp webhook. `deps.authenticate` already
 * checks the OPR subscription (the registry adds it); patient and webhook routes check it per
 * request with `productWriteAllowed`.
 */
export const createRouter = (deps) => createOpsRouter(deps);

/** Background jobs, run only by a process that serves OPR. */
export const jobs = Object.freeze([
  {
    // Retries incoming WhatsApp messages; nothing to retry when WhatsApp is switched off.
    name: 'whatsapp_retry_sweep',
    intervalMs: 60_000,
    enabled: ({ whatsappSender }) => whatsappSender.provider !== 'none',
    run: ({ services }) => services.whatsappProcessor.sweep(),
  },
]);

/** Numbers for the platform console (C6). OPR adds nothing to the signed-in context. */
export const usage = Object.freeze({ patients: countActivePatients });
