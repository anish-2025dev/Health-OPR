import { Router } from 'express';
import { patientsRouter } from './modules/patients/routes.js';
import { privacyRouter } from './modules/patients/privacy.routes.js';
import { portalRouter } from './modules/patients/portal.routes.js';
import {
  authenticatePatient as authenticatePatientMiddleware,
  createPatientTokens,
  patientAccountRouter,
  patientAuthRouter,
} from './modules/patient-accounts/index.js';
import {
  appointmentsRouter,
  doctorsRouter,
  queueRouter,
  trackingRouter,
} from './modules/clinic/routes.js';
import { whatsappSettingsRouter, whatsappWebhookRouter } from './modules/whatsapp/routes.js';
import { clinicAnalyticsRouter } from './modules/clinic/analytics.js';
import { branchesRouter } from '../../shared/branches/index.js';
import { encountersRouter } from './modules/encounters/index.js';
import { ipdRouter } from './modules/ipd/index.js';
import { billingRouter } from './modules/billing/index.js';
import { insuranceRouter } from './modules/insurance/index.js';
import { pharmacyRouter } from './modules/pharmacy/index.js';
import { labRouter } from './modules/lab/index.js';
import { nursingRouter } from './modules/nursing/index.js';
import { clinicalRouter } from './modules/clinical/index.js';
import { requireModule } from '../../shared/subscriptions/modules.js';
import { intelligenceRouter } from './modules/intelligence/index.js';
import { roleAnalyticsRouter } from './modules/role-analytics/index.js';

/**
 * Suntek-OPR (Hospital Management & Operations) Domain Router.
 *
 * Encapsulates all Hospital Operations modules:
 * - Patient master directory, family links, and duplicate detection/merge
 * - Patient privacy, DPDP consent tracking, and notice versioning
 * - Doctor profiles, weekly scheduling, and doctor time-off
 * - Appointment booking (row locks, idempotency) and live queue management
 * - Public tracking links (/public/track/:code) and waiting displays
 * - WhatsApp Cloud API bot and webhook processing
 * - Patient portal (/patient, /patient-auth, /public/clinics)
 * - Clinic operational analytics
 * - Encounters (visits) and inpatient care: wards, beds, admissions, transfers, discharge
 * - Patient billing and payments, with GST rules as effective-dated data
 * - Pharmacy batch inventory and dispensing (FEFO; each dispense is billed)
 * - Lab and radiology orders (each billed), sample collection, results and release
 * - Nursing station: vital signs and observations of admitted patients, alert ranges as data
 * - Clinical consultations: doctors' notes (draft, signed, addenda), prescriptions, patient timeline
 * - Hospital intelligence dashboard: read-only aggregates of the modules above (/analytics/intelligence)
 * - Role analytics dashboards (/analytics/role/<view>): clinic, doctor (own), nursing, pharmacy, lab, reception
 */
export function createOpsRouter({
  db,
  config,
  authenticate,
  limiterStore,
  whatsappProcessor,
  whatsappSender,
  notifier,
  smsSender,
  logger,
}) {
  const router = Router();
  // `authenticate` arrives with the OPR subscription and agreement check already applied by the
  // product registry (src/products/registry.js): without them the product is read-only (Suntek
  // Part 2 §7–8, owner decision 2026-11-22).

  router.use('/patients', authenticate, patientsRouter({ db }));
  router.use('/privacy', authenticate, privacyRouter({ db }));
  router.use('/doctors', authenticate, doctorsRouter({ db }));
  router.use('/appointments', authenticate, appointmentsRouter({ db, notifier }));
  router.use('/queue', authenticate, queueRouter({ db }));
  router.use('/encounters', authenticate, encountersRouter({ db }));
  router.use('/ipd', authenticate, ipdRouter({ db }));
  router.use('/billing', authenticate, billingRouter({ db }));
  router.use('/insurance', authenticate, insuranceRouter({ db }));
  router.use('/pharmacy', authenticate, pharmacyRouter({ db }));
  router.use('/lab', authenticate, labRouter({ db }));
  // Gated modules (D1): off for a hospital until Suntek switches them on after the review.
  router.use('/nursing', authenticate, requireModule('nursing'), nursingRouter({ db }));
  router.use('/clinical', authenticate, requireModule('clinical'), clinicalRouter({ db }));
  router.use('/analytics', clinicAnalyticsRouter({ db, authenticate }));
  router.use('/analytics', intelligenceRouter({ db, authenticate }));
  router.use('/analytics', roleAnalyticsRouter({ db, authenticate }));
  router.use('/branches', authenticate, branchesRouter({ db }));

  router.use(
    '/webhooks/whatsapp',
    whatsappWebhookRouter({ db, config, processor: whatsappProcessor, logger }),
  );
  router.use(
    '/integrations',
    authenticate,
    whatsappSettingsRouter({ db, config, whatsapp: whatsappSender }),
  );

  // Patient's live queue link (token, position and estimate only).
  router.use('/public/track', trackingRouter({ db, rateLimitStore: limiterStore }));

  // Public clinic portal (QR landing page): no staff login; uses its own phone-verified token.
  const patientTokens = createPatientTokens(config);
  const authenticatePatient = authenticatePatientMiddleware({ db, tokens: patientTokens });
  router.use(
    '/patient-auth',
    patientAuthRouter({
      db,
      config,
      sms: smsSender,
      tokens: patientTokens,
      rateLimitStore: limiterStore,
    }),
  );
  router.use(
    '/patient',
    patientAccountRouter({
      db,
      config,
      authenticate: authenticatePatient,
      sms: smsSender,
      rateLimitStore: limiterStore,
    }),
  );
  router.use(
    '/public/clinics',
    portalRouter({
      db,
      config,
      logger,
      rateLimitStore: limiterStore,
      authenticatePatient,
      notifier,
    }),
  );

  return router;
}
