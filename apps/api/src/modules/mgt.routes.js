import { Router } from 'express';
import { withProductGate } from './subscriptions/gate.js';
import { orgStructureRouters } from './org-structure/index.js';
import { employeesRouter, selfProfileRouter } from './hr-employees/index.js';
import { hrDeviceRouter, selfDeviceRouter } from './device/index.js';
import { claimsRouter, selfClaimsRouter } from './hr-claims/index.js';
import {
  hrProfileRequestsRouter,
  selfProfileRequestsRouter,
} from './hr-employees/profile-requests.js';
import { tasksRouter, selfTasksRouter } from './tasks/index.js';
import { shiftRequestsRouter, selfShiftRequestsRouter } from './org-structure/shift-requests.js';
import { attendanceRouter, selfAttendanceRouter } from './hr-attendance/routes.js';
import { leaveRouter, selfLeaveRouter } from './hr-leave/routes.js';
import { messagesRouter, selfMessagesRouter } from './messages/index.js';
import { statutoryRouter } from './hr-statutory/routes.js';
import { payrollRouter, selfPayslipRouter } from './hr-payroll/routes.js';
import { analyticsRouter } from './analytics/index.js';
import { peopleAnalyticsRouter, selfAnalyticsRouter } from './people-analytics/index.js';
import { branchesRouter } from './branches/index.js';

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
export function createMgtRouter({ db, config, authenticate, smsSender, otp, logger, storage }) {
  const router = Router();
  // Every signed-in route of this product checks the organization's subscription and agreement:
  // without them the product is read-only (Suntek Part 2 §7–8, owner decision 2026-11-22).
  authenticate = withProductGate(authenticate, { db, config, logger, productCode: 'SUNTEK_MGT' });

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
  router.use('/analytics', analyticsRouter({ db, sections: ['workforce', 'owner'], authenticate }));
  router.use('/analytics', peopleAnalyticsRouter({ db, authenticate }));
  router.use('/branches', authenticate, branchesRouter({ db }));

  return router;
}
