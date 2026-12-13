import { Router } from 'express';
import { orgStructureRouters } from './modules/org-structure/index.js';
import { employeesRouter, selfProfileRouter } from './modules/hr-employees/index.js';
import { hrDeviceRouter, selfDeviceRouter } from './modules/device/index.js';
import { claimsRouter, selfClaimsRouter } from './modules/hr-claims/index.js';
import {
  hrProfileRequestsRouter,
  selfProfileRequestsRouter,
} from './modules/hr-employees/profile-requests.js';
import { tasksRouter, selfTasksRouter } from './modules/tasks/index.js';
import {
  shiftRequestsRouter,
  selfShiftRequestsRouter,
} from './modules/org-structure/shift-requests.js';
import { attendanceRouter, selfAttendanceRouter } from './modules/hr-attendance/routes.js';
import { leaveRouter, selfLeaveRouter } from './modules/hr-leave/routes.js';
import { messagesRouter, selfMessagesRouter } from './modules/messages/index.js';
import { statutoryRouter } from './modules/hr-statutory/routes.js';
import { payrollRouter, selfPayslipRouter } from './modules/hr-payroll/routes.js';
import { hrsAnalyticsRouter } from './modules/people-analytics/sections.js';
import { peopleAnalyticsRouter, selfAnalyticsRouter } from './modules/people-analytics/index.js';
import { branchesRouter } from '../../shared/branches/index.js';
import { employeeSignInRouter } from './modules/employee-sign-in/routes.js';

/**
 * Suntek-HRS (HRMS) Domain Router.
 *
 * Encapsulates all Human Resource Management and Workforce Operations modules:
 * - Organization structure (departments, designations, shifts, holidays)
 * - Employee directory, profile updates, and hardware device restrictions
 * - Time and attendance, geofencing, and regularizations
 * - Leave policies, requests, and 2-level approvals
 * - Task assignments, progress tracking, and workload analytics
 * - Employee claims, salary advances, and loans
 * - Shift change and swap requests
 * - Payroll settings, statutory compliance rules, pay runs, and payslips
 * - Internal employee messaging and broadcast notifications
 * - Workforce & owner analytics, HR and self-service role dashboards (people-analytics)
 */
export function createMgtRouter({
  db,
  config,
  authenticate,
  smsSender,
  otp,
  logger,
  storage,
  limiterStore,
  employeeLogin,
}) {
  const router = Router();
  // `authenticate` arrives with the HRS subscription and agreement check already applied by the
  // product registry (src/products/registry.js): without them the product is read-only (Suntek
  // Part 2 §7–8, owner decision 2026-11-22).

  // Employee mobile-code sign-in, before any signed-in route (plan M5, decision 32). Its service
  // refuses organizations without HRS, so it needs no sign-in or product gate.
  router.use(
    '/auth/employee',
    employeeSignInRouter({ config, rateLimitStore: limiterStore, employeeLogin }),
  );

  const structure = orgStructureRouters({ db });
  router.use('/departments', authenticate, structure.departments);
  router.use('/designations', authenticate, structure.designations);
  router.use('/shifts', authenticate, structure.shifts);
  router.use('/holidays', authenticate, structure.holidays);

  router.use('/hr/employees', authenticate, employeesRouter({ db }));
  router.use('/hr/employees', authenticate, hrDeviceRouter({ db }));
  router.use('/hr/claims', authenticate, claimsRouter({ db, storage }));
  router.use('/hr/profile-requests', authenticate, hrProfileRequestsRouter({ db }));

  router.use('/tasks', authenticate, tasksRouter({ db }));
  router.use('/shift-requests', authenticate, shiftRequestsRouter({ db }));
  router.use('/attendance', authenticate, attendanceRouter({ db }));
  router.use('/leave', authenticate, leaveRouter({ db }));

  router.use('/me/leave', authenticate, selfLeaveRouter({ db }));
  router.use('/me/payslips', authenticate, selfPayslipRouter({ db }));
  router.use('/me/messages', authenticate, selfMessagesRouter({ db }));
  router.use('/me/tasks', authenticate, selfTasksRouter({ db }));
  router.use('/me/claims', authenticate, selfClaimsRouter({ db, storage }));
  router.use('/me/device', authenticate, selfDeviceRouter({ db }));
  router.use('/me/profile', authenticate, selfProfileRouter({ db }));
  router.use('/me/profile-requests', authenticate, selfProfileRequestsRouter({ db }));
  router.use('/me/shift-requests', authenticate, selfShiftRequestsRouter({ db }));
  router.use('/me/analytics', authenticate, selfAnalyticsRouter({ db }));
  router.use('/me', authenticate, selfAttendanceRouter({ db, otp }));

  router.use('/messages', authenticate, messagesRouter({ db, config, sms: smsSender, logger }));
  router.use('/payroll/statutory', authenticate, statutoryRouter({ db }));
  router.use('/payroll', authenticate, payrollRouter({ db }));
  router.use('/analytics', hrsAnalyticsRouter({ db, authenticate }));
  router.use('/analytics', peopleAnalyticsRouter({ db, authenticate }));
  router.use('/branches', authenticate, branchesRouter({ db }));

  return router;
}
