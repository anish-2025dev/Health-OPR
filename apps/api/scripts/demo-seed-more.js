/**
 * DEMO2 ONLY: the second half of the demo seed (called by scripts/seed-demo.js). Fills every screen
 * with enough fictional records to demonstrate each scenario: today's queue in every state, past,
 * future, cancelled and rescheduled appointments, doctor leave, tasks in every status, claims and
 * salary advances, attendance corrections, profile and shift change requests, leave in every state,
 * payroll awaiting approval, patient privacy requests, and several hospitals in the platform console.
 *
 * Everything goes through the real API (validation, permissions, audit), as the signed-in role that
 * would do it in real life. Each scenario is a separate section: if one fails (for example no free
 * slot is left late in the evening), it is reported and the rest still runs. The summary at the end
 * counts the records per module and flags any module below its demo minimum.
 *
 * All people, numbers and hospitals are fictional. Money is in rupees as strings (claims in paise).
 */
import { withSystem } from '../src/core/db.js';
import { addDays, dayOfWeek } from '../src/modules/hr-attendance/calc.js';

/** Minimum records per module for a convincing demo (checked after seeding). */
export const DEMO_MINIMUMS = {
  organizations: 4,
  branches: 4,
  users: 18,
  employees: 15,
  doctors: 4,
  doctor_schedules: 20,
  doctor_time_off: 2,
  patients: 15,
  appointments: 10,
  queue_entries: 100,
  consents: 30,
  data_principal_requests: 3,
  attendance_days: 200,
  attendance_regularizations: 3,
  leave_requests: 5,
  leave_balance_adjustments: 2,
  payroll_runs: 2,
  payroll_items: 15,
  payroll_adjustments: 2,
  tasks: 8,
  task_comments: 3,
  employee_claims: 4,
  profile_update_requests: 3,
  shift_change_requests: 3,
  employee_messages: 4,
  platform_admins: 2,
  platform_audit_logs: 5,
  user_invites: 1,
};

const PLATFORM_WIDE = [
  'organizations',
  'branches',
  'users',
  'user_invites',
  'platform_admins',
  'platform_audit_logs',
];

export async function seedMore(ctx) {
  const {
    call,
    asUser,
    employeeToken,
    login,
    db,
    org,
    domain,
    platformEmail,
    password,
    today,
    holiday,
    workday,
    prev,
    emp,
    patients,
    doctors,
    leaveTypes,
  } = ctx;
  const warnings = [];
  const section = async (name, fn) => {
    try {
      await fn();
    } catch (err) {
      warnings.push(`${name}: ${err.message}`);
    }
  };
  // The most recent working day strictly before `date` (Sunday off, not the holiday).
  const pastWorkday = (date, back = 1) => {
    let d = addDays(date, -back);
    while (dayOfWeek(d) === 0 || d === holiday) d = addDays(d, -1);
    return d;
  };
  const tokens = {};
  const as = async (key, fn) => {
    tokens[key] ??= await login(key);
    return asUser(tokens[key], fn);
  };
  // employeeToken caches one session per mobile (sign-in codes have a 30-second cooldown).
  const asEmployee = async (name, mobile, fn) => asUser(await employeeToken(mobile), fn);
  const P = patients;
  const E = (name) => emp[name].id;

  // ---------------------------------------------------------------- clinic: today's queue
  await section("today's queue", async () => {
    const book = async (patient, doctor, date) => {
      const { slots } = await call('GET', `/doctors/${doctor.id}/slots?date=${date}`);
      const slot = slots.find((s) => s.available);
      if (!slot) return null;
      return call('POST', '/appointments', {
        patientId: P[patient],
        doctorId: doctor.id,
        slotStart: slot.start,
      });
    };
    await as('reception', async () => {
      // More bookings today (only future slots exist, so late in the day there may be none).
      for (const [patient, doctor] of [
        ['Fatima Demo', doctors.A],
        ['Gopal Demo', doctors.A],
        ['Neha Demo', doctors.B],
        ['Manoj Demo', doctors.C],
        ['Tanvi Demo', doctors.D],
      ])
        await book(patient, doctor, today);
      // Walk-ins, one with priority (elderly patient).
      const walkIns = [];
      for (const [patient, priority] of [
        ['Harish Demo', 2],
        ['Meenal Demo', 0],
        ['Arun Demo', 0],
        ['Priya Demo', 1],
        ['Sunita Demo', 0],
      ]) {
        walkIns.push(
          await call('POST', '/queue/walk-ins', {
            patientId: P[patient],
            doctorId: doctors.A.id,
            priority,
            ...(priority ? { priorityReason: 'Senior citizen / unwell, seen first' } : {}),
          }),
        );
      }
      // Move the queue on: one completed, one in consultation, one called, one no-show.
      const [first, second, third, fourth] = walkIns;
      for (const action of ['call', 'start', 'complete'])
        await call('POST', `/queue/entries/${first.id}/${action}`, {});
      for (const action of ['call', 'start'])
        await call('POST', `/queue/entries/${second.id}/${action}`, {});
      await call('POST', `/queue/entries/${third.id}/call`, {});
      await call('POST', `/queue/entries/${fourth.id}/no-show`, {});
      // Booked patients who have arrived (checked in) and wait.
      const board = await call('GET', `/queue?doctorId=${doctors.A.id}&date=${today}`);
      for (const e of (board.entries ?? []).filter((x) => x.status === 'booked').slice(0, 2))
        await call('POST', `/queue/entries/${e.id}/check-in`, {});
    });
  });

  // ---------------------------------------------------------------- clinic: future and cancelled
  await section('future appointments', async () => {
    await as('reception', async () => {
      const d1 = workday(addDays(today, 1));
      const next = [d1, workday(addDays(d1, 1)), workday(addDays(d1, 2))];
      const made = [];
      for (const [i, [patient, doctor]] of [
        ['Asha Demo', doctors.A],
        ['Kabir Demo', doctors.B],
        ['Zoya Demo', doctors.B],
        ['Rohit Demo', doctors.A],
        ['Aarav Demo', doctors.B],
        ['Sunita Demo', doctors.A],
        ['Fatima Demo', doctors.A],
        ['Harish Demo', doctors.B],
        ['Tanvi Demo', doctors.A],
        ['Meenal Demo', doctors.B],
        ['Manoj Demo', doctors.A],
        ['Gopal Demo', doctors.B],
      ].entries()) {
        const date = next[i % 3];
        const { slots } = await call('GET', `/doctors/${doctor.id}/slots?date=${date}`);
        const slot = slots.filter((s) => s.available)[i];
        if (slot)
          made.push(
            await call('POST', '/appointments', {
              patientId: P[patient],
              doctorId: doctor.id,
              slotStart: slot.start,
            }),
          );
      }
      if (made[0])
        await call('POST', `/appointments/${made[0].id}/cancel`, {
          reason: 'Patient asked to cancel (travelling)',
        });
      if (made[1])
        await call('POST', `/appointments/${made[1].id}/cancel`, {
          reason: 'Doctor unavailable, patient will call back',
        });
    });
  });

  // ---------------------------------------------------------------- clinic: doctor leave
  await section('doctor time off', async () => {
    await as('clinic', async () => {
      await call('POST', `/doctors/${doctors.B.id}/time-off`, {
        date: workday(addDays(today, 5)),
        reason: 'Conference',
      });
      await call('POST', `/doctors/${doctors.C.id}/time-off`, {
        date: workday(addDays(today, 12)),
        reason: 'Personal leave',
      });
    });
  });

  // ---------------------------------------------------------------- patient privacy requests
  await section('privacy requests', async () => {
    await as('clinic', async () => {
      const make = (patient, requestType, details) =>
        call('POST', '/privacy/requests', { patientId: P[patient], requestType, details });
      await make('Gopal Demo', 'access', 'Wants a copy of all visit records held about him.');
      const correction = await make(
        'Neha Demo',
        'correction',
        'Date of birth on file is wrong; ID shown at the desk.',
      );
      await call('PATCH', `/privacy/requests/${correction.id}`, { status: 'in_progress' });
      const grievance = await make(
        'Arun Demo',
        'grievance',
        'Received an appointment reminder on an old number.',
      );
      await call('PATCH', `/privacy/requests/${grievance.id}`, {
        status: 'completed',
        resolution: 'Old number removed after verifying the patient. Apology sent.',
      });
      await make('Harish Demo', 'nomination', 'Nominates his daughter to act for him.');
    });
  });

  // ---------------------------------------------------------------- leave in every state
  await section('leave requests', async () => {
    const leaveFor = (name, mobile, type, start, days, reason) =>
      asEmployee(name, mobile, () =>
        call('POST', '/me/leave/requests', {
          leaveTypeId: leaveTypes[type].id,
          startDate: workday(start),
          endDate: workday(addDays(workday(start), days - 1)),
          reason,
        }),
      );
    const imran = await leaveFor(
      'Imran',
      '9000000104',
      'CL',
      addDays(today, 4),
      1,
      'Personal work',
    );
    const divya = await leaveFor(
      'Divya',
      '9000000108',
      'CL',
      addDays(today, 9),
      2,
      'Sister wedding',
    );
    await leaveFor('Leela', '9000000106', 'SL', addDays(today, 1), 1, 'Fever, doctor advised rest');
    await leaveFor('Suresh', '9000000115', 'CL', addDays(today, 15), 3, 'Family trip');
    await as('manager', () =>
      call('POST', `/leave/requests/${imran.id}/reject`, {
        comment: 'Front desk is short-staffed that day; please pick another date.',
      }),
    );
    await as('manager2', () => call('POST', `/leave/requests/${divya.id}/approve`, {}));
    // Opening balances carried over from last year, and one HR correction.
    const year = Number(today.slice(0, 4));
    await as('hr', async () => {
      await call('POST', '/leave/adjustments', {
        employeeId: E('Ravi Demo'),
        leaveTypeId: leaveTypes.CL.id,
        year,
        days: 3,
        kind: 'opening',
        reason: 'Carried forward from last year',
      });
      await call('POST', '/leave/adjustments', {
        employeeId: E('Sara Demo'),
        leaveTypeId: leaveTypes.SL.id,
        year,
        days: -1,
        reason: 'Correction: one sick day taken before joining the system',
      });
    });
  });

  // ---------------------------------------------------------------- attendance corrections
  await section('attendance corrections', async () => {
    const ask = (name, mobile, back, body) =>
      asEmployee(name, mobile, () =>
        call('POST', '/me/attendance/regularizations', { date: pastWorkday(today, back), ...body }),
      );
    const a = await ask('Ravi', '9000000102', 2, {
      checkOut: '18:15',
      reason: 'Forgot to check out after the evening shift',
    });
    const b = await ask('Kiran', '9000000107', 3, {
      checkIn: '09:00',
      reason: 'Phone battery died at the door; signed the register',
    });
    await ask('Sara', '9000000103', 4, {
      checkIn: '08:55',
      reason: 'Location did not update in the basement ward',
    });
    await ask('Leela', '9000000106', 5, {
      status: 'present',
      reason: 'Was on duty at the camp, not absent',
    });
    await as('manager2', () => call('POST', `/attendance/regularizations/${a.id}/approve`, {}));
    await as('manager', () =>
      call('POST', `/attendance/regularizations/${b.id}/reject`, {
        comment: 'The register shows 09:40 that day.',
      }),
    );
  });

  // ---------------------------------------------------------------- tasks in every status
  await section('tasks', async () => {
    const made = {};
    await as('hr', async () => {
      for (const [key, title, who, priority, days, review] of [
        ['fire', 'Complete fire-safety training', 'Ravi Demo', 'high', 5, true],
        ['stock', 'Count pharmacy stock for month end', 'Farhan Demo', 'medium', 3, false],
        ['reg', 'Update the patient registration desk guide', 'Imran Demo', 'low', 10, true],
        ['bmw', 'Bio-medical waste log check', 'Suresh Demo', 'critical', 1, true],
        ['crash', 'Restock the emergency crash cart', 'Sara Demo', 'high', 2, true],
        ['qc', 'Calibrate the lab analyser', 'Rekha Demo', 'medium', 7, false],
        ['feedback', 'Collect patient feedback forms', 'Leela Demo', 'low', 6, false],
        ['roster', 'Prepare next month nursing roster', 'Vikram Demo', 'medium', 8, false],
        ['audit', 'Hand-hygiene audit, ward 2', 'Divya Demo', 'high', -2, false],
      ]) {
        made[key] = await call('POST', '/tasks', {
          title,
          description: 'Demo task (fictional).',
          assignedToEmployeeId: E(who),
          priority,
          startDate: addDays(today, -3),
          deadline: addDays(today, days),
          requiresReview: review,
        });
      }
    });
    const mine = (name, mobile, id, status, completionNotes) =>
      asEmployee(name, mobile, () =>
        call('PATCH', `/me/tasks/${id}/status`, {
          status,
          ...(completionNotes ? { completionNotes } : {}),
        }),
      );
    await mine('Farhan', '9000000113', made.stock.id, 'in_progress');
    await mine('Imran', '9000000104', made.reg.id, 'completed', 'Guide updated and printed.');
    await mine('Rekha', '9000000116', made.qc.id, 'on_hold');
    await mine('Ravi', '9000000102', made.fire.id, 'completed', 'Training certificate attached.');
    await mine('Sara', '9000000103', made.crash.id, 'completed', 'All items restocked.');
    await mine('Suresh', '9000000115', made.bmw.id, 'in_progress');
    await asEmployee('Farhan', '9000000113', () =>
      call('POST', `/me/tasks/${made.stock.id}/comments`, {
        body: 'Half the shelves done; finishing tomorrow.',
      }),
    );
    await asEmployee('Suresh', '9000000115', () =>
      call('POST', `/me/tasks/${made.bmw.id}/comments`, {
        body: 'Ward 1 and 2 logs checked; ward 3 pending.',
      }),
    );
    await as('hr', async () => {
      await call('POST', `/tasks/${made.fire.id}/review`, {
        decision: 'approve',
        comment: 'Well done.',
      });
      await call('POST', `/tasks/${made.crash.id}/review`, {
        decision: 'return',
        comment: 'Defibrillator pads are still missing.',
      });
      await call('POST', `/tasks/${made.bmw.id}/comments`, {
        body: 'Please finish today; the inspector visits tomorrow.',
      });
      await call('PATCH', `/tasks/${made.feedback.id}`, { status: 'cancelled' });
    });
  });

  // ---------------------------------------------------------------- claims and salary advances
  await section('claims', async () => {
    await as('owner', () =>
      call('PUT', '/hr/claims/loan-settings', {
        loans: { enabled: true, hrLimit: '10000000' }, // ₹1,00,000 in paise
        advances: { enabled: true, hrLimit: '3000000' }, // ₹30,000
      }),
    );
    const submit = (name, mobile, body) =>
      asEmployee(name, mobile, () => call('POST', '/me/claims', body));
    const advance = await submit('Ravi', '9000000102', {
      claimType: 'salary_advance',
      requestedAmount: '1500000',
      purpose: 'Advance for a family medical expense',
      durationMonths: 3,
    });
    await submit('Leela', '9000000106', {
      claimType: 'loan',
      requestedAmount: '5000000',
      purpose: 'Two-wheeler loan to commute to work',
      durationMonths: 12,
    });
    const insurance = await submit('Kiran', '9000000107', {
      claimType: 'insurance',
      requestedAmount: '850000',
      purpose: 'Hospital bill for a minor surgery (cashless was declined)',
    });
    const other = await submit('Divya', '9000000108', {
      claimType: 'other',
      claimTypeLabel: 'Training course fee',
      requestedAmount: '1200000',
      purpose: 'Critical-care nursing course fee',
    });
    await submit('Anita', '9000000114', {
      claimType: 'insurance',
      requestedAmount: '320000',
      purpose: 'Spectacles reimbursement',
    });
    await as('hr', async () => {
      await call('POST', `/hr/claims/${advance.id}/decide`, {
        status: 'approved',
        approvedAmount: '1500000',
        approvedMonths: 3,
        decisionComment: 'Approved; recovered over 3 salaries.',
      });
      await call('POST', `/hr/claims/${insurance.id}/decide`, {
        status: 'approved',
        approvedAmount: '800000',
        decisionComment: 'Approved up to the policy limit.',
      });
      await call('POST', `/hr/claims/${other.id}/decide`, {
        status: 'rejected',
        decisionComment: 'Course is not on this year’s approved training list.',
      });
    });
  });

  // ---------------------------------------------------------------- profile and shift requests
  await section('profile change requests', async () => {
    const ask = (name, mobile, changes, reason) =>
      asEmployee(name, mobile, () => call('POST', '/me/profile-requests', { changes, reason }));
    const a = await ask(
      'Sara',
      '9000000103',
      { emergencyContactName: 'Rafiq Demo', emergencyContactPhone: '9000000301' },
      'New emergency contact',
    );
    const b = await ask(
      'Kiran',
      '9000000107',
      { other: 'Please change my mobile to 90000 00399 (old SIM lost).' },
      'Lost SIM card',
    );
    await ask('Divya', '9000000108', { fullName: 'Divya R. Demo' }, 'Name as on new ID card');
    await as('hr', async () => {
      await call('POST', `/hr/profile-requests/${a.id}/decide`, { status: 'approved' });
      await call('POST', `/hr/profile-requests/${b.id}/decide`, {
        status: 'rejected',
        decisionComment: 'Please visit HR with the new SIM so we can verify the number.',
      });
    });
  });

  await section('shift change requests', async () => {
    const evening = await as('hr', () =>
      call('POST', '/shifts', {
        name: 'Evening 14–22',
        startTime: '14:00',
        endTime: '22:00',
        breakMinutes: 30,
      }),
    );
    await as('hr', () =>
      call('POST', '/shifts', {
        name: 'Night 22–06 (rotational)',
        startTime: '22:00',
        endTime: '06:00',
        breakMinutes: 30,
      }),
    );
    const ask = (name, mobile, body) =>
      asEmployee(name, mobile, () => call('POST', '/me/shift-requests', body));
    const a = await ask('Ravi', '9000000102', {
      requestType: 'temporary',
      requestedShiftId: evening.id,
      effectiveFrom: workday(addDays(today, 3)),
      effectiveTo: workday(addDays(today, 6)),
      reason: 'Evening classes this week',
    });
    const b = await ask('Imran', '9000000104', {
      requestType: 'permanent',
      requestedShiftId: evening.id,
      effectiveFrom: workday(addDays(today, 14)),
      reason: 'Moving closer; prefer evenings',
    });
    await ask('Divya', '9000000108', {
      requestType: 'swap',
      swapWithEmployeeId: E('Sara Demo'),
      effectiveFrom: workday(addDays(today, 2)),
      reason: 'Swap with Sara for a family function',
    });
    await as('manager2', () =>
      call('POST', `/shift-requests/${a.id}/decide`, { status: 'approved' }),
    );
    await as('manager', () =>
      call('POST', `/shift-requests/${b.id}/decide`, {
        status: 'rejected',
        decisionComment: 'Evening desk is full; revisit next quarter.',
      }),
    );
  });

  // ---------------------------------------------------------------- messages
  await section('messages', async () => {
    await as('hr', async () => {
      await call('POST', '/messages', {
        category: 'general',
        title: 'New uniform sizes',
        body: 'Please send your uniform size to HR by Friday.',
        audience: { type: 'all' },
      });
      await call('POST', '/messages', {
        category: 'general',
        title: 'Pharmacy stock count',
        body: 'Month-end stock count on the last working day, 6 pm.',
        audience: { type: 'employees', employeeIds: [E('Farhan Demo'), E('Anita Demo')] },
      });
    });
  });

  // ---------------------------------------------------------------- payroll this month (pending)
  await section('payroll in progress', async () => {
    await as('payroll', async () => {
      const month = today.slice(0, 7);
      if (month === prev) return;
      const run = await call('POST', '/payroll/runs', { month });
      await call('POST', `/payroll/runs/${run.id}/adjustments`, {
        employeeId: E('Ravi Demo'),
        kind: 'earning',
        label: 'Night-duty allowance',
        amount: '1500',
        reason: 'Covered four night shifts',
      });
      await call('POST', `/payroll/runs/${run.id}/adjustments`, {
        employeeId: E('Kiran Demo'),
        kind: 'deduction',
        label: 'Uniform recovery',
        amount: '450',
        reason: 'Second uniform set',
      });
      await call('POST', `/payroll/runs/${run.id}/adjustments`, {
        employeeId: E('Kavya Demo'),
        kind: 'earning',
        label: 'Performance bonus',
        amount: '5000',
        reason: 'Quarterly patient feedback score',
      });
      await call('POST', `/payroll/runs/${run.id}/calculate`);
      // Left calculated, not approved: the owner/payroll manager can approve it during the demo.
    });
  });

  // ---------------------------------------------------------------- employee status changes
  await section('employee statuses', async () => {
    await as('hr', async () => {
      await call('PATCH', `/hr/employees/${E('Anita Demo')}`, { employmentStatus: 'on_notice' });
    });
  });

  // ---------------------------------------------------------------- platform console
  await section('platform console hospitals', async () => {
    const platformToken = (
      await call('POST', '/platform/auth/login', { email: platformEmail, password })
    ).accessToken;
    await asUser(platformToken, async () => {
      const onboard = (name, code, ownerName) =>
        call('POST', '/platform/organizations', {
          name,
          code,
          branchName: 'Main',
          branchCode: 'MAIN',
          ownerName,
          ownerEmail: `owner@${code}.${domain}`,
        });
      const active = await onboard('Green Valley Clinic (demo)', 'greenvalley', 'Anil Owner Demo');
      const suspended = await onboard(
        'Lakeside Nursing Home (demo)',
        'lakeside',
        'Bina Owner Demo',
      );
      const pending = await onboard('Hilltop Eye Care (demo)', 'hilltop', 'Chetan Owner Demo');
      const trial = await onboard('Riverside Diagnostics (demo)', 'riverside', 'Deepa Owner Demo');
      const idOf = (o) => o.organization?.id ?? o.id;
      const ownerOf = async (o) => {
        const detail = await call('GET', `/platform/organizations/${idOf(o)}`);
        return detail.owners?.[0]?.id ?? detail.organization?.owners?.[0]?.id;
      };
      // Products: one hospital has both, one is on a trial, one only the HR system.
      const sub = (o, product, status, reason) =>
        call('PUT', `/platform/organizations/${idOf(o)}/subscriptions/${product}`, {
          status,
          reason,
        });
      await sub(active, 'SUNTEK_MGT', 'active', 'Signed annual plan (demo)');
      await sub(active, 'SUNTEK_OPS', 'active', 'Signed annual plan (demo)');
      await call('PUT', `/platform/organizations/${idOf(trial)}/subscriptions/SUNTEK_OPS`, {
        status: 'trial',
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        reason: '30-day trial (demo)',
      });
      await sub(suspended, 'SUNTEK_MGT', 'active', 'Signed plan (demo)');
      // Owner invites: a new one-time link for the hospital still onboarding.
      const pendingOwner = await ownerOf(pending);
      if (pendingOwner)
        await call('POST', `/platform/organizations/${idOf(pending)}/invites`, {
          userId: pendingOwner,
        });
      await call('POST', `/platform/organizations/${idOf(suspended)}/suspend`, {
        reason: 'Payment overdue by 60 days (demo)',
      });
    });
  });

  // ---------------------------------------------------------------- summary and minimums
  const counts = await withSystem(db, async (trx) => {
    const out = {};
    for (const table of Object.keys(DEMO_MINIMUMS)) {
      const q = trx(table);
      // Hospital tables: the demo hospital only. Platform-wide ones: every hospital.
      if (!PLATFORM_WIDE.includes(table)) q.where({ organization_id: org });
      out[table] = Number((await q.count({ n: '*' }).first()).n);
    }
    return out;
  });
  const belowMinimum = Object.entries(DEMO_MINIMUMS)
    .filter(([t, min]) => counts[t] < min)
    .map(([t, min]) => `${t}: ${counts[t]} (minimum ${min})`);
  return { counts, warnings, belowMinimum };
}
