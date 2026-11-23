import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { apiV1Router } from './api/v1/index.js';
import { serveDemoWebsites } from './demo/websites.js';
import { errorHandler, notFoundHandler, requestId } from './core/middleware.js';

/**
 * Builds the Express app. Dependencies are injected so tests can run without live services.
 * @param {{
 *   config: object,
 *   logger: import('pino').Logger,
 *   checks: Record<string, () => Promise<unknown>>,
 *   db?: import('knex').Knex,
 *   rateLimitStore?: { increment(key: string, windowSec: number): Promise<number> },
 * }} deps
 */
export function createApp({ config, logger, checks, db, rateLimitStore, sms, whatsapp, storage }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: config.APP_ENV !== 'test',
      // Log the minimum needed for tracing. Headers, query strings and bodies may carry personal data.
      serializers: {
        req: (req) => ({
          id: req.id,
          correlationId: req.correlationId,
          method: req.method,
          path: req.url?.split('?')[0],
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  const allowedOrigins = [
    config.FRONTEND_URL,
    config.PATIENT_SITE_URL,
    config.MGT_FRONTEND_URL,
    config.OPS_FRONTEND_URL,
    config.PLATFORM_CONSOLE_URL,
  ].filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.get('/healthz', (req, res) => {
    res.json({ status: 'ok' });
  });
  app.use(
    express.json({
      limit: '1mb',
      // Webhook signatures are computed over the exact bytes received.
      verify: (req, res, buf) => {
        if (req.originalUrl.startsWith('/api/v1/webhooks/')) req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  // Authenticated API responses must never be cached by browsers or proxies.
  app.use('/api/v1', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(
    '/api/v1',
    apiV1Router({ app, config, checks, db, rateLimitStore, sms, whatsapp, storage, logger }),
  );

  // DEMO2 ONLY: the single-service demo also serves the staff app and the patient site.
  if (config.DEMO_SERVE_WEB) serveDemoWebsites(app, logger);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
