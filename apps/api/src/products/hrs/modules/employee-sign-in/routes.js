import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../../../core/validate.js';
import { rateLimit } from '../../../../core/rate-limit.js';
import { mobileSchema } from '../../../../core/phone.js';
import { meta, refreshCookie } from '../../../../shared/authentication/auth.routes.js';

const companySchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, 'Enter your company code');
const employeeOtpRequestSchema = z.object({ company: companySchema, mobile: mobileSchema });
const employeeOtpVerifySchema = z.object({
  company: companySchema,
  mobile: mobileSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code'),
  deviceFingerprint: z.string().trim().max(500).optional(),
  deviceLabel: z.string().trim().max(200).optional(),
});

/**
 * Employee mobile + code sign-in: an HRS route (plan M5, decisions 3 and 32), mounted at
 * `/auth/employee` only by a process that serves HRS. URLs, bodies, rate limits and limiter names
 * (decision 35) are unchanged from when it lived in shared `/auth`. No sign-in or product gate: the
 * service refuses an organization without HRS exactly like an unknown company or number.
 */
export function employeeSignInRouter({ config, rateLimitStore, employeeLogin }) {
  const router = Router();
  const { set: setRefreshCookie } = refreshCookie(config);

  const otpLimiterByIp = rateLimit({
    store: rateLimitStore,
    prefix: 'emp-otp-ip',
    limit: 30,
    windowSec: 15 * 60,
    key: (req) => req.ip ?? 'unknown',
  });
  const mobileKey = (req) =>
    String(req.body?.mobile ?? '')
      .replace(/\D/g, '')
      .slice(-10);
  const otpRequestLimiterByMobile = rateLimit({
    store: rateLimitStore,
    prefix: 'emp-otp-req-mobile',
    limit: 10,
    windowSec: 15 * 60,
    key: mobileKey,
  });
  // Each code also allows only 5 wrong attempts (see otp module); this caps guessing across codes.
  const otpVerifyLimiterByMobile = rateLimit({
    store: rateLimitStore,
    prefix: 'emp-otp-verify-mobile',
    limit: 25,
    windowSec: 15 * 60,
    key: mobileKey,
  });

  router.post('/request-otp', otpLimiterByIp, otpRequestLimiterByMobile, async (req, res) => {
    const body = validate(employeeOtpRequestSchema, req.body);
    const r = await employeeLogin.requestOtp({ ...body, ip: req.ip ?? null });
    res.status(202).json({
      message: r.demoCode
        ? 'The code is shown below instead of being sent.'
        : 'If this mobile number is registered with this company, a 6-digit code has been sent on WhatsApp or by SMS.',
      expiresInSeconds: 300,
      ...(r.demoCode ? { demoCode: r.demoCode } : {}),
    });
  });

  router.post('/verify-otp', otpLimiterByIp, otpVerifyLimiterByMobile, async (req, res) => {
    const body = validate(employeeOtpVerifySchema, req.body);
    const result = await employeeLogin.verifyOtp({ ...body, meta: meta(req) });
    setRefreshCookie(res, result.refreshToken);
    res.json({ accessToken: result.accessToken, expiresIn: result.expiresIn });
  });

  return router;
}
