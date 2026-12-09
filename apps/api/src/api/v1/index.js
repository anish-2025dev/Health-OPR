import { Router } from 'express';
import { runExpiryWarnings } from '../../modules/subscriptions/expiry-warnings.js';
import { subscriptionsRouter } from '../../modules/subscriptions/routes.js';
import { agreementsRouter } from '../../modules/agreements/routes.js';
import { startIntervalJob } from '../../core/jobs.js';
import { healthRouter } from './health.routes.js';
import { createAuthService } from '../../modules/authentication/auth.service.js';
import { authRouter } from '../../modules/authentication/auth.routes.js';
import { authenticate as authenticateMiddleware } from '../../modules/authentication/middleware.js';
import { createTokenService } from '../../modules/authentication/tokens.js';
import { organizationsRouter } from '../../modules/organizations/index.js';
import { branchesRouter } from '../../modules/branches/index.js';
import { usersRouter } from '../../modules/staff-access/users.routes.js';
import { auditRouter } from '../../modules/audit/index.js';
import { createMemoryStore } from '../../core/rate-limit.js';
import { createSmsSender } from '../../integrations/sms/index.js';
import { createWhatsAppSender } from '../../integrations/whatsapp/index.js';
import { createOtpService } from '../../modules/otp/index.js';
import { createStorage } from '../../integrations/storage/index.js';
import { createEmployeeLogin } from '../../modules/authentication/employee-login.js';
import { createPlatformDomainRouter } from '../../modules/platform.routes.js';
import { buildProducts, productHooks } from '../../products/registry.js';

/**
 * Versioned API surface mounted at /api/v1.
 *
 * - Shared routes (sign-in, organizations, branches, users, audit log, subscriptions, agreements)
 *   are served in every `PRODUCT_MODE`.
 * - Products come from the product registry (`src/products/registry.js`, plan M2a): a process builds
 *   only the routes, services and jobs of the products its mode serves. Each product is served
 *   under its alias (`/api/v1/mgt/*`, `/api/v1/ops/*`) and, for HRS and OPR, at the root paths
 *   clients use today (`/api/v1/*`).
 * - /api/v1/platform/*: the platform console, in modes `all` and `platform`.
 */
export function apiV1Router({
  app,
  config,
  checks,
  db,
  rateLimitStore,
  sms,
  whatsapp,
  storage,
  logger,
}) {
  const router = Router();
  router.use('/health', healthRouter({ checks }));

  if (!db) return router; // health-only mode (unit tests without a database)

  const tokens = createTokenService(config);
  // Hooks of every product in the registry, whatever this process serves (plan M2c: C2, C6).
  const hooks = productHooks();
  const authService = createAuthService({
    db,
    config,
    tokens,
    authContextHooks: hooks.authContext,
  });
  const authenticate = authenticateMiddleware({ tokens, authService });
  const smsSender = sms ?? createSmsSender(config, { logger });
  const limiterStore = rateLimitStore ?? createMemoryStore();
  const whatsappSender = whatsapp ?? createWhatsAppSender(config);
  const fileStorage = storage ?? createStorage(config);
  const otp = createOtpService({ db, config, sms: smsSender, whatsapp: whatsappSender, logger });
  const productMode = config.PRODUCT_MODE || 'all';
  // Only the products this process serves: their services, routers and jobs (plan M2a, J1, P12).
  const products = buildProducts({
    mode: productMode,
    deps: {
      db,
      config,
      authenticate,
      logger,
      smsSender,
      whatsappSender,
      otp,
      storage: fileStorage,
      limiterStore,
    },
  });
  // Services that need draining at shutdown (server.js) and that tests wait on.
  if (app) for (const p of products) Object.assign(app.locals, p.services);
  if (config.APP_ENV !== 'test') {
    // Shared: 3-day subscription expiry warnings (idempotent; safe on several servers).
    startIntervalJob({
      name: 'subscription_expiry_warnings',
      run: () => runExpiryWarnings({ db, sms: smsSender, logger }),
      logger,
      intervalMs: 15 * 60_000,
    });
    for (const job of products.flatMap((p) => p.jobs)) startIntervalJob({ ...job, logger });
  }
  const employeeLogin = createEmployeeLogin({ db, otp, authService });

  // 1. Shared Authentication & Tenancy Foundation
  router.use(
    '/auth',
    authRouter({
      config,
      db,
      authService,
      authenticate,
      rateLimitStore: limiterStore,
      employeeLogin,
    }),
  );
  router.use('/organizations', authenticate, organizationsRouter({ db }));
  router.use('/branches', authenticate, branchesRouter({ db }));
  router.use('/users', authenticate, usersRouter({ db }));
  router.use('/audit-logs', authenticate, auditRouter({ db }));
  router.use('/subscriptions', authenticate, subscriptionsRouter({ db }));
  router.use('/agreements', authenticate, agreementsRouter({ db }));

  // 2. Products from the registry: under their alias and, where kept, at the root paths.
  for (const { product, router: productRouter } of products) {
    router.use(product.aliasPath, productRouter);
    if (product.legacyRootMount) router.use(productRouter);
  }

  if (productMode === 'all' || productMode === 'platform') {
    const platformDomainRouter = createPlatformDomainRouter({
      db,
      config,
      rateLimitStore: limiterStore,
      usage: hooks.usage,
      logger,
    });
    router.use('/platform', platformDomainRouter);
  }

  return router;
}
