// Phase 0a skeleton for V-06: two parallel approvals of one pending leave request.
// Complete the setup with the existing helpers in apps/api/tests/integration/leave.test.js
// (leave type, employee with a reporting manager, pending request), then:
//
//   const [a, b] = await Promise.all([
//     api(managerA).post(`/leave/requests/${id}/approve`),
//     api(managerB).post(`/leave/requests/${id}/approve`),
//   ]);
//   expect([a.status, b.status].sort()).toEqual([200, 409]);
//   // and exactly one 'leave.approved' audit row and one employee message
//
// Expected to be flaky-fail on main today (state read before FOR UPDATE in hr-leave/routes.js:517-523).
export {};
