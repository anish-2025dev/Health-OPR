/**
 * The second half of the sample seed (called by scripts/seed-sample.js; development and staging
 * only). Fills every screen with enough fictional records to show each scenario: today's queue in every state, past,
 * future, cancelled and rescheduled appointments, doctor leave, tasks in every status, claims and
 * salary advances, attendance corrections, profile and shift change requests, leave in every state,
 * payroll awaiting approval, patient privacy requests, and several hospitals in the platform console.
 *
 * Everything goes through the real API (validation, permissions, audit), as the signed-in role that
 * would do it in real life. Each scenario is a separate section: if one fails (for example no free
 * slot is left late in the evening), it is reported and the rest still runs. The summary at the end
 * counts the records per module and flags any module below its sample minimum.
 *
 * All people, numbers and hospitals are fictional. Money is in rupees as strings (claims in paise).
 */
import { withSystem } from '../src/core/db.js';
import { addDays, dayOfWeek } from '../src/products/hrs/modules/hr-attendance/calc.js';
import { localParts } from '../src/core/time.js';
import { seedHmsHistory } from './sample-seed-hms.js';

/**
 * A leave cannot cross the leave year end (hr-leave service), so a sample leave that would run past
 * 31 December ends on it instead, whatever day the seed runs.
 */
export const leaveEnd = (start, end) =>
  end.slice(0, 4) > start.slice(0, 4) ? `${start.slice(0, 4)}-12-31` : end;

/** Minimum records per module for a convincing demo (checked after seeding). */
export const DEMO_MINIMUMS = {
  organizations: 4,
  branches: 4,
  users: 18,
  employees: 15,
  doctors: 4,
  doctor_schedules: 20,
  doctor_time_off: 2,
  patients: 30, // 17 families' members plus 17 more for the hospital history
  appointments: 10,
  queue_entries: 100,
  consents: 30,
  data_principal_requests: 3,
  attendance_days: 1500, // six months for 16 people (trend tables are never empty)
  attendance_regularizations: 3,
  leave_requests: 48, // at least 3 for each of the 16 employees
  leave_balance_adjustments: 2,
  payroll_runs: 5, // approved history months plus last month
  payroll_items: 15,
  payroll_adjustments: 2,
  tasks: 8,
  task_comments: 3,
  employee_claims: 36, // an advance and a loan for each employee, plus the scenario ones
  profile_update_requests: 3,
  shift_change_requests: 3,
  employee_messages: 4,
  platform_admins: 2,
  platform_audit_logs: 5,
  user_invites: 1,
  // HMS P2 (+ density): 4 wards, 24 beds; ~34 admissions over six weeks (4 with a transfer),
  // 10 in hospital now (+ 1 bed under maintenance).
  wards: 4,
  beds: 24,
  ipd_admissions: 30,
  encounters: 50,
  // HMS P3 (+ density): the owner's sample GST rules (6 categories); ~70 bills in every state over
  // six weeks (admissions and outpatient visits), ~50 payments by cash, card and UPI.
  tax_rules: 6,
  patient_bills: 50,
  bill_line_items: 250,
  bill_payments: 40,
  // HMS P4 (+ density): 42 medicines, ~60 batches (low stock, near expiry, expired), six weeks of
  // dispenses billed to patients (most against signed prescriptions).
  inventory_items: 40,
  inventory_batches: 55,
  inventory_movements: 120,
  pharmacy_dispenses: 60,
  // HMS P5 (+ density): 15 lab and 5 radiology tests; ~100 orders over six weeks in every status,
  // released hours after ordering, some abnormal.
  diagnostic_tests: 20,
  diagnostic_test_parameters: 40,
  diagnostic_orders: 80,
  diagnostic_results: 70,
  diagnostic_result_values: 200,
  // HMS P6 (+ density): sample alert ranges (8 vitals); readings every 4–6 hours for everyone in a
  // bed now and some for past stays; two corrections.
  vital_alert_ranges: 8,
  nursing_observations: 250,
  // HMS P7 (+ density): signed ward-round and outpatient notes by all four doctors, a few drafts,
  // prescriptions (most dispensed), addenda.
  clinical_notes: 50,
  prescriptions: 30,
  prescription_items: 45,
  clinical_note_addenda: 2,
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
  // Employees who are also team leaders have a staff login and must use it (mobile sign-in is
  // refused for them). Everyone else signs in with the mobile; employeeToken caches one session
  // per mobile because sign-in codes have a 30-second cooldown.
  const STAFF_LOGIN = { Suresh: 'teamlead', Farhan: 'teamlead2' };
  const asEmployee = async (name, mobile, fn) => {
    const key = STAFF_LOGIN[name.split(' ')[0]];
    return key ? as(key, fn) : asUser(await employeeToken(mobile), fn);
  };
  const P = patients;
  const E = (name) => emp[name].id;
  // Shared between the master-data sections and the later ones (HMS P4/P5).
  const medIds = {};
  const labTests = {};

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
        ['Fatima Khan', doctors.A],
        ['Gopal Krishnan', doctors.A],
        ['Neha Gupta', doctors.B],
        ['Manoj Patel', doctors.C],
        ['Tanvi Chopra', doctors.D],
      ])
        await book(patient, doctor, today);
      // Walk-ins, one with priority (elderly patient).
      const walkIns = [];
      for (const [patient, priority] of [
        ['Harish Bhat', 2],
        ['Meenal Desai', 0],
        ['Arun Mishra', 0],
        ['Priya Sharma', 1],
        ['Sunita Patel', 0],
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

  // ---------------------------------------------------------------- clinic: the other doctors' queues
  // Every doctor has a live queue today (walk-ins are allowed even outside booked sessions).
  await section("other doctors' queues", async () => {
    await as('reception', async () => {
      const plan = [
        // Patients with no booking with that doctor today (one active visit per doctor per day).
        [
          doctors.B,
          ['Zoya Ansari', 'Aarav Patel', 'Meenal Desai', 'Arun Mishra'],
          ['complete', 'start'],
        ],
        [doctors.C, ['Priya Sharma', 'Fatima Khan', 'Harish Bhat'], ['complete', 'call']],
        [doctors.D, ['Gopal Krishnan', 'Neha Gupta', 'Rohit Sharma'], ['start']],
      ];
      for (const [doctor, people, moves] of plan) {
        const entries = [];
        for (const patient of people)
          entries.push(
            await call('POST', '/queue/walk-ins', { patientId: P[patient], doctorId: doctor.id }),
          );
        for (const [i, move] of moves.entries()) {
          const steps = {
            complete: ['call', 'start', 'complete'],
            start: ['call', 'start'],
            call: ['call'],
          };
          for (const action of steps[move])
            await call('POST', `/queue/entries/${entries[i].id}/${action}`, {});
        }
      }
    });
  });

  // ---------------------------------------------------------------- clinic: future and cancelled
  await section('future appointments', async () => {
    await as('reception', async () => {
      const d1 = workday(addDays(today, 1));
      const next = [d1, workday(addDays(d1, 1)), workday(addDays(d1, 2))];
      const made = [];
      for (const [i, [patient, doctor]] of [
        ['Asha Rao', doctors.A],
        ['Kabir Rao', doctors.B],
        ['Zoya Ansari', doctors.B],
        ['Rohit Sharma', doctors.A],
        ['Aarav Patel', doctors.B],
        ['Sunita Patel', doctors.A],
        ['Fatima Khan', doctors.A],
        ['Harish Bhat', doctors.B],
        ['Tanvi Chopra', doctors.A],
        ['Meenal Desai', doctors.B],
        ['Manoj Patel', doctors.A],
        ['Gopal Krishnan', doctors.B],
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
      await make('Gopal Krishnan', 'access', 'Wants a copy of all visit records held about him.');
      const correction = await make(
        'Neha Gupta',
        'correction',
        'Date of birth on file is wrong; ID shown at the desk.',
      );
      await call('PATCH', `/privacy/requests/${correction.id}`, { status: 'in_progress' });
      const grievance = await make(
        'Arun Mishra',
        'grievance',
        'Received an appointment reminder on an old number.',
      );
      await call('PATCH', `/privacy/requests/${grievance.id}`, {
        status: 'completed',
        resolution: 'Old number removed after verifying the patient. Apology sent.',
      });
      await make('Harish Bhat', 'nomination', 'Nominates his daughter to act for him.');
    });
  });

  // ---------------------------------------------------------------- leave in every state
  await section('leave requests', async () => {
    const leaveFor = (name, mobile, type, start, days, reason) =>
      asEmployee(name, mobile, () =>
        call('POST', '/me/leave/requests', {
          leaveTypeId: leaveTypes[type].id,
          startDate: workday(start),
          endDate: leaveEnd(workday(start), workday(addDays(workday(start), days - 1))),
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
    // One withdrawn by the employee, one where the manager asked a question first.
    const kiran = await leaveFor('Kiran', '9000000107', 'CL', addDays(today, 18), 1, 'Bank work');
    await asEmployee('Kiran', '9000000107', () =>
      call('POST', `/me/leave/requests/${kiran.id}/cancel`, {}),
    );
    const rekha = await leaveFor(
      'Rekha',
      '9000000116',
      'SL',
      addDays(today, 6),
      2,
      'Minor surgery',
    );
    await as('teamlead', () =>
      call('POST', `/leave/requests/${rekha.id}/request-info`, {
        question: 'Please share the surgery date confirmation from the hospital.',
      }),
    );
    // Anita's request waits for her team leader (Farhan).
    await leaveFor(
      'Anita',
      '9000000114',
      'CL',
      addDays(today, 11),
      1,
      'Notice-period handover trip',
    );
    // Opening balances carried over from last year, and one HR correction.
    const year = Number(today.slice(0, 4));
    await as('hr', async () => {
      await call('POST', '/leave/adjustments', {
        employeeId: E('Ravi Kumar'),
        leaveTypeId: leaveTypes.CL.id,
        year,
        days: 3,
        kind: 'opening',
        reason: 'Carried forward from last year',
      });
      await call('POST', '/leave/adjustments', {
        employeeId: E('Sara George'),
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
    // The two that get decided stay in this month: last month's payroll is approved and locked,
    // so on the first days of a month they are for today instead.
    const thisMonth = (back) => {
      const d = pastWorkday(today, back);
      return d.slice(0, 7) === today.slice(0, 7) ? d : today;
    };
    const askDecided = (name, mobile, back, body) =>
      asEmployee(name, mobile, () =>
        call('POST', '/me/attendance/regularizations', { date: thisMonth(back), ...body }),
      );
    const a = await askDecided('Ravi', '9000000102', 2, {
      checkOut: '18:15',
      reason: 'Forgot to check out after the evening shift',
    });
    const b = await askDecided('Kiran', '9000000107', 3, {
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
        ['fire', 'Complete fire-safety training', 'Ravi Kumar', 'high', 5, true],
        ['stock', 'Count pharmacy stock for month end', 'Farhan Qureshi', 'medium', 3, false],
        ['reg', 'Update the patient registration desk guide', 'Imran Sheikh', 'low', 10, true],
        ['bmw', 'Bio-medical waste log check', 'Suresh Naidu', 'critical', 1, true],
        ['crash', 'Restock the emergency crash cart', 'Sara George', 'high', 2, true],
        ['qc', 'Calibrate the lab analyser', 'Rekha Hegde', 'medium', 7, false],
        ['feedback', 'Collect patient feedback forms', 'Leela Joshi', 'low', 6, false],
        ['roster', 'Prepare next month nursing roster', 'Vikram Reddy', 'medium', 8, false],
        ['audit', 'Hand-hygiene audit, ward 2', 'Divya Nair', 'high', -2, false],
      ]) {
        made[key] = await call('POST', '/tasks', {
          title,
          description: 'Please complete this task by the due date.',
          assignedToEmployeeId: E(who),
          priority,
          // Dates cannot be in the past (owner rule 2026-11-24): created as of today, then aged
          // below as if they had been assigned three days ago.
          startDate: today,
          deadline: addDays(today, Math.max(days, 0)),
          requiresReview: review,
        });
      }
    });
    await withSystem(db, async (trx) => {
      await trx('tasks')
        .whereIn(
          'id',
          Object.values(made).map((t) => t.id),
        )
        .update({ start_date: addDays(today, -3) });
      // The hand-hygiene audit was due two days ago: an overdue task.
      await trx('tasks')
        .where({ id: made.audit.id })
        .update({ deadline: addDays(today, -2) });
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
    // Finance: the advance is paid out, the insurance claim is scheduled for payment.
    await as('finance', async () => {
      await call('POST', `/hr/claims/${advance.id}/payout`, {
        paidOn: pastWorkday(today, 2),
        reference: 'NEFT-SRH-0001',
      });
    });
    // A second salary advance, approved, with the payout scheduled (Finance → Payouts to make).
    const advance2 = await submit('Divya', '9000000108', {
      claimType: 'salary_advance',
      requestedAmount: '1000000',
      purpose: 'Advance for college fees',
      durationMonths: 2,
    });
    await as('hr', () =>
      call('POST', `/hr/claims/${advance2.id}/decide`, {
        status: 'approved',
        approvedAmount: '1000000',
        approvedMonths: 2,
      }),
    );
    await as('finance', () =>
      call('POST', `/hr/claims/${advance2.id}/payout`, {
        expectedPaymentDate: workday(addDays(today, 3)),
      }),
    );
    // First instalment of the advance recovered.
    await as('hr', () => call('POST', `/hr/claims/${advance.id}/repay`, { amount: '500000' }));
    // A second loan, approved and paid, with two instalments recovered.
    const loan = await submit('Imran', '9000000104', {
      claimType: 'loan',
      requestedAmount: '6000000',
      purpose: 'Home repair after the monsoon',
      durationMonths: 6,
    });
    await as('hr', () =>
      call('POST', `/hr/claims/${loan.id}/decide`, {
        status: 'approved',
        approvedAmount: '6000000',
        approvedMonths: 6,
        decisionComment: 'Approved; 6 monthly deductions.',
      }),
    );
    await as('finance2', () =>
      call('POST', `/hr/claims/${loan.id}/payout`, {
        paidOn: pastWorkday(today, 20),
        reference: 'NEFT-SRH-0002',
      }),
    );
    await as('hr', async () => {
      await call('POST', `/hr/claims/${loan.id}/repay`, { amount: '1000000' });
      await call('POST', `/hr/claims/${loan.id}/repay`, { amount: '1000000' });
    });
  });

  // ---------------------------------------------------------------- profile and shift requests
  await section('profile change requests', async () => {
    const ask = (name, mobile, changes, reason) =>
      asEmployee(name, mobile, () => call('POST', '/me/profile-requests', { changes, reason }));
    const a = await ask(
      'Sara',
      '9000000103',
      { emergencyContactName: 'Rafiq Sheikh', emergencyContactPhone: '9000000301' },
      'New emergency contact',
    );
    const b = await ask(
      'Kiran',
      '9000000107',
      { other: 'Please change my mobile to 90000 00399 (old SIM lost).' },
      'Lost SIM card',
    );
    await ask('Divya', '9000000108', { fullName: 'Divya R. Nair' }, 'Name as on new ID card');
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
      swapWithEmployeeId: E('Sara George'),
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
        audience: { type: 'employees', employeeIds: [E('Farhan Qureshi'), E('Anita Fernandes')] },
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
        employeeId: E('Ravi Kumar'),
        kind: 'earning',
        label: 'Night-duty allowance',
        amount: '1500',
        reason: 'Covered four night shifts',
      });
      await call('POST', `/payroll/runs/${run.id}/adjustments`, {
        employeeId: E('Kiran Patil'),
        kind: 'deduction',
        label: 'Uniform recovery',
        amount: '450',
        reason: 'Second uniform set',
      });
      await call('POST', `/payroll/runs/${run.id}/adjustments`, {
        employeeId: E('Kavya Iyer'),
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
      await call('PATCH', `/hr/employees/${E('Anita Fernandes')}`, {
        employmentStatus: 'on_notice',
      });
    });
  });

  // ---------------------------------------------------------------- who is in today
  // A busy morning (test report: "nobody checked in today"): most of the team has checked in,
  // a few late; the rest (and every demo login) can check in during the demo. Only times that
  // have already passed: before 07:30 IST nobody is in yet.
  await section("today's check-ins", async () => {
    const now = localParts(new Date(), 'Asia/Kolkata').minutes;
    if (now < 7 * 60 + 30 || dayOfWeek(today) === 0 || today === holiday) return;
    const hhmm = (m) =>
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const planned = [
      ['Meena Kulkarni', 8 * 60 + 52],
      ['Vikram Reddy', 8 * 60 + 47],
      ['Kavya Iyer', 8 * 60 + 58],
      ['Arjun Menon', 9 * 60 + 3],
      ['Nisha Thomas', 8 * 60 + 55],
      ['Imran Sheikh', 9 * 60 + 24], // late
      ['Leela Joshi', 8 * 60 + 59],
      ['Farhan Qureshi', 9 * 60 + 1],
      ['Suresh Naidu', 9 * 60 + 38], // late
      ['Rekha Hegde', 8 * 60 + 56],
    ];
    await as('hr', async () => {
      for (const [i, [name, at]] of planned.entries()) {
        const checkIn = hhmm(Math.min(at, now - 15 - i));
        await call('PUT', `/attendance/employees/${E(name)}/days/${today}`, {
          checkIn,
          reason: 'Checked in this morning',
        });
      }
    });
  });

  // ---------------------------------------------------------------- every employee login has data
  // Whoever the presenter signs in as, each "my ..." page shows at least one record.
  await section('employee self-service coverage', async () => {
    const people = [
      ['Ravi Kumar', '9000000102'],
      ['Sara George', '9000000103'],
      ['Divya Nair', '9000000108'],
      ['Imran Sheikh', '9000000104'],
      ['Leela Joshi', '9000000106'],
      ['Kiran Patil', '9000000107'],
      ['Farhan Qureshi', '9000000113'],
      ['Anita Fernandes', '9000000114'],
      ['Suresh Naidu', '9000000115'],
      ['Rekha Hegde', '9000000116'],
    ];
    const evening = (await as('hr', () => call('GET', '/shifts'))).data?.find((x) =>
      x.name.startsWith('Evening'),
    );
    for (const [i, [name, mobile]] of people.entries()) {
      const mine = (path) => asEmployee(name, mobile, () => call('GET', path));
      const send = (path, body) => asEmployee(name, mobile, () => call('POST', path, body));
      const count = (r) => (Array.isArray(r) ? r.length : (r?.data?.length ?? 0));
      // Each item on its own: one refusal (e.g. no balance left) never skips the others.
      const ensure = async (label, path, create) => {
        try {
          if (!count(await mine(path))) await create();
        } catch (err) {
          warnings.push(`coverage ${name} ${label}: ${err.message}`);
        }
      };
      // Sick leave in the coming week: granted for the whole year up front, so a date that falls
      // in January still has balance (casual leave accrues month by month).
      await ensure('leave', '/me/leave/requests', () =>
        send('/me/leave/requests', {
          leaveTypeId: leaveTypes.SL.id,
          startDate: workday(addDays(today, 3 + (i % 4))),
          endDate: workday(addDays(today, 3 + (i % 4))),
          reason: ['Medical appointment', 'Eye check-up', 'Dental visit', 'Fever'][i % 4],
        }),
      );
      // Varied, like real requests (test report: every correction said the same thing).
      const corrections = [
        { checkOut: '18:05', reason: 'Forgot to check out at the end of the shift' },
        { checkIn: '08:55', reason: 'Phone had no network at the gate' },
        { checkOut: '20:10', reason: 'Stayed late for an emergency admission' },
        { checkIn: '09:00', reason: 'Was at the outreach camp from the morning' },
        { checkOut: '17:30', reason: 'Left with permission for a family emergency' },
      ];
      await ensure('correction', '/me/attendance/regularizations', () =>
        send('/me/attendance/regularizations', {
          date: pastWorkday(today, 7 + i),
          ...corrections[i % corrections.length],
        }),
      );
      const claimPurposes = [
        'Out-patient medicine bills (reimbursement)',
        'Spectacles for reading',
        'Physiotherapy sessions after a sprain',
        'Child vaccination charges',
        'Diagnostic tests prescribed by the doctor',
      ];
      await ensure('claim', '/me/claims', () =>
        send('/me/claims', {
          claimType: 'insurance',
          requestedAmount: String(150000 + i * 25000),
          purpose: claimPurposes[i % claimPurposes.length],
        }),
      );
      if (evening)
        await ensure('shift request', '/me/shift-requests', () =>
          send('/me/shift-requests', {
            requestType: 'temporary',
            requestedShiftId: evening.id,
            effectiveFrom: workday(addDays(today, 25 + i)),
            effectiveTo: workday(addDays(today, 26 + i)),
            reason: 'Family commitment in the mornings that week',
          }),
        );
      await ensure('profile request', '/me/profile-requests', () =>
        send('/me/profile-requests', {
          changes: { emergencyContactName: `${name.split(' ')[0]} family contact` },
          reason: 'Updating my emergency contact',
        }),
      );
      await ensure('task', '/me/tasks', () =>
        as('hr', () =>
          call('POST', '/tasks', {
            title: 'Read and sign the updated infection-control policy',
            assignedToEmployeeId: E(name),
            priority: 'medium',
            deadline: addDays(today, 7),
          }),
        ),
      );
    }
  });

  // ---------------------------------------------------------------- leave history for everyone
  // Every one of the 16 employees gets at least 3 leave requests: one taken in the past (approved),
  // one waiting for a decision, one rejected, and every third person also one they cancelled.
  // Decided by the reporting manager (or team leader); people with no manager by HR.
  const ALL_EMPLOYEES = [
    // [name, mobile, who decides their leave]
    ['Meena Kulkarni', '9000000101', 'hr'],
    ['Vikram Reddy', '9000000109', 'hr'],
    ['Kavya Iyer', '9000000105', 'hr'],
    ['Arjun Menon', '9000000112', 'hr2'],
    ['Nisha Thomas', '9000000110', 'manager2'],
    ['Pooja Shetty', '9000000111', 'manager2'],
    ['Ravi Kumar', '9000000102', 'manager2'],
    ['Sara George', '9000000103', 'manager2'],
    ['Divya Nair', '9000000108', 'manager2'],
    ['Imran Sheikh', '9000000104', 'manager'],
    ['Leela Joshi', '9000000106', 'manager'],
    ['Kiran Patil', '9000000107', 'manager'],
    ['Farhan Qureshi', '9000000113', 'manager'],
    ['Anita Fernandes', '9000000114', 'teamlead2'],
    ['Suresh Naidu', '9000000115', 'manager2'],
    ['Rekha Hegde', '9000000116', 'teamlead'],
  ];
  // Employees with a staff login (managers, doctors, nurses, team leaders) use it for "My ...".
  const STAFF_OF = {
    Meena: 'manager',
    Vikram: 'manager2',
    Kavya: 'doctor',
    Arjun: 'doctor2',
    Nisha: 'nurse',
    Pooja: 'nurse2',
    Suresh: 'teamlead',
    Farhan: 'teamlead2',
  };
  const asAnyEmployee = async (name, mobile, fn) => {
    const key = STAFF_OF[name.split(' ')[0]];
    return key ? as(key, fn) : asUser(await employeeToken(mobile), fn);
  };

  await section('leave history for everyone', async () => {
    const PAST_REASONS = [
      'Family function',
      'Child’s school annual day',
      'Fever, rested at home',
      'House shifting',
      'Festival at home town',
      'Personal work',
    ];
    const FUTURE_REASONS = [
      'Cousin’s wedding',
      'Dental procedure',
      'Visiting parents',
      'Passport appointment',
      'Child’s exam week',
      'Short trip with family',
    ];
    const REJECT_COMMENTS = [
      'Two others from the team are already on leave that week.',
      'Audit week: please choose dates after the 15th.',
      'Short-staffed during the health camp; please move by a week.',
    ];
    // Casual leave first; if its balance has run out, sick leave (granted for the year up front).
    const apply = (name, mobile, start, days, reason) =>
      asAnyEmployee(name, mobile, async () => {
        const body = (type) => ({
          leaveTypeId: leaveTypes[type].id,
          startDate: start,
          endDate: leaveEnd(start, workday(addDays(start, days - 1))),
          reason,
        });
        try {
          return await call('POST', '/me/leave/requests', body('CL'));
        } catch (err) {
          if (!String(err.message).includes('INSUFFICIENT_BALANCE')) throw err;
          return call('POST', '/me/leave/requests', body('SL'));
        }
      });
    for (const [i, [name, mobile, decider]] of ALL_EMPLOYEES.entries()) {
      const each = async (label, fn) => {
        try {
          await fn();
        } catch (err) {
          warnings.push(`leave history ${name} ${label}: ${err.message}`);
        }
      };
      // 1. Approved and already taken earlier this month. Months with an approved payroll are
      //    locked for new leave, so on the first days of a month it is approved upcoming leave.
      await each('approved', async () => {
        const back = pastWorkday(today, 1 + (i % 12));
        const start =
          back.slice(0, 7) === today.slice(0, 7) ? back : workday(addDays(today, 30 + i));
        const r = await apply(
          name,
          mobile,
          start,
          start < today ? 1 : 1 + (i % 2),
          PAST_REASONS[i % PAST_REASONS.length],
        );
        await as(decider, () =>
          call('POST', `/leave/requests/${r.id}/approve`, { comment: 'Approved. Enjoy.' }),
        );
      });
      // 2. Waiting for a decision (fills every manager's, team leader's and HR's inbox).
      await each('pending', () =>
        apply(
          name,
          mobile,
          workday(addDays(today, 21 + i)),
          1,
          FUTURE_REASONS[i % FUTURE_REASONS.length],
        ),
      );
      // 3. Rejected, with the reason the employee sees.
      await each('rejected', async () => {
        const r = await apply(
          name,
          mobile,
          workday(addDays(today, 40 + i)),
          2,
          FUTURE_REASONS[(i + 3) % FUTURE_REASONS.length],
        );
        await as(decider, () =>
          call('POST', `/leave/requests/${r.id}/reject`, {
            comment: REJECT_COMMENTS[i % REJECT_COMMENTS.length],
          }),
        );
      });
      // 4. Every third person also withdrew a request themselves.
      if (i % 3 === 0)
        await each('cancelled', async () => {
          const r = await apply(name, mobile, workday(addDays(today, 60 + i)), 1, 'Plans changed');
          await asAnyEmployee(name, mobile, () =>
            call('POST', `/me/leave/requests/${r.id}/cancel`, {}),
          );
        });
    }
  });

  // ---------------------------------------------------------------- an advance and a loan each
  // Every employee has one salary advance and one loan, rotating through the whole life cycle so
  // HR and Finance always have work waiting: pending (HR to decide), approved and waiting for the
  // payout (Finance), paid with instalments recovered, and rejected.
  await section('advances and loans for everyone', async () => {
    const STATES = ['pending', 'awaiting_payout', 'paid', 'rejected'];
    const submit = (name, mobile, body) =>
      asAnyEmployee(name, mobile, () => call('POST', '/me/claims', body));
    const drive = async (claim, state, months, amount, i) => {
      if (state === 'pending') return;
      if (state === 'rejected') {
        await as('hr2', () =>
          call('POST', `/hr/claims/${claim.id}/decide`, {
            status: 'rejected',
            decisionComment:
              i % 2
                ? 'An earlier advance is still being recovered; please apply after it closes.'
                : 'Amount is above what your salary can repay in this period.',
          }),
        );
        return;
      }
      await as('hr', () =>
        call('POST', `/hr/claims/${claim.id}/decide`, {
          status: 'approved',
          approvedAmount: amount,
          approvedMonths: months,
          decisionComment: `Approved; recovered over ${months} salaries.`,
        }),
      );
      const finance = i % 2 ? 'finance2' : 'finance';
      if (state === 'awaiting_payout') {
        // Half of them have an expected payment date; the other half wait for Finance to set one.
        if (i % 2)
          await as(finance, () =>
            call('POST', `/hr/claims/${claim.id}/payout`, {
              expectedPaymentDate: workday(addDays(today, 2 + (i % 5))),
            }),
          );
        return;
      }
      await as(finance, () =>
        call('POST', `/hr/claims/${claim.id}/payout`, {
          paidOn: pastWorkday(today, 35 + i),
          reference: `NEFT-SRH-${String(100 + i).padStart(4, '0')}`,
        }),
      );
      const instalment = (BigInt(amount) / BigInt(months)).toString();
      await as('hr', () => call('POST', `/hr/claims/${claim.id}/repay`, { amount: instalment }));
    };
    const ADVANCE_PURPOSES = [
      'Child’s school admission fee',
      'Medical bills for a parent',
      'Rent deposit for a new house',
      'Festival expenses',
    ];
    const LOAN_PURPOSES = [
      'Two-wheeler for the commute',
      'Home repair',
      'Sister’s wedding',
      'Laptop for a nursing course',
    ];
    for (const [i, [name, mobile]] of ALL_EMPLOYEES.entries()) {
      const each = async (label, fn) => {
        try {
          await fn();
        } catch (err) {
          warnings.push(`claims ${name} ${label}: ${err.message}`);
        }
      };
      // Amounts in paise, within the HR approval limits (advances ₹30,000, loans ₹1,00,000).
      const advanceAmount = String((5 + (i % 6) * 3) * 100000); // ₹5,000 to ₹20,000
      const loanAmount = String((20 + (i % 5) * 15) * 100000); // ₹20,000 to ₹80,000
      await each('advance', async () => {
        const c = await submit(name, mobile, {
          claimType: 'salary_advance',
          requestedAmount: advanceAmount,
          purpose: ADVANCE_PURPOSES[i % ADVANCE_PURPOSES.length],
          durationMonths: 2 + (i % 3),
        });
        await drive(c, STATES[i % 4], 2 + (i % 3), advanceAmount, i);
      });
      await each('loan', async () => {
        const c = await submit(name, mobile, {
          claimType: 'loan',
          requestedAmount: loanAmount,
          purpose: LOAN_PURPOSES[i % LOAN_PURPOSES.length],
          durationMonths: 6 + (i % 3) * 3,
        });
        await drive(c, STATES[(i + 2) % 4], 6 + (i % 3) * 3, loanAmount, i);
      });
    }
  });

  // ---------------------------------------------------------------- holidays (this year and next)
  // National holidays, so the Holidays page is never empty, even late in December. Added after
  // attendance and payroll so they never change the seeded pay.
  await section('holidays', async () => {
    const year = Number(today.slice(0, 4));
    function foundationDay() {
      for (let d = addDays(today, 2); d.slice(0, 7) === today.slice(0, 7); d = addDays(d, 1))
        if (dayOfWeek(d) !== 0 && d !== holiday) return [[d, 'Hospital foundation day']];
      return [];
    }
    await as('hr', async () => {
      for (const [date, name] of [
        [`${year}-01-26`, 'Republic Day'],
        [`${year}-08-15`, 'Independence Day'],
        [`${year}-10-02`, 'Gandhi Jayanti'],
        [`${year}-12-25`, 'Christmas'],
        [`${year + 1}-01-26`, 'Republic Day'],
        // A hospital holiday later this month, so "Holidays this month" is not empty (report M11).
        ...foundationDay(),
      ]) {
        if (date === holiday) continue;
        await call('POST', '/holidays', { date, name }).catch((err) => {
          if (!String(err.message).includes('409')) throw err;
        });
      }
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
      const active = await onboard('Green Valley Clinic', 'greenvalley', 'Anil Sethi');
      const suspended = await onboard('Lakeside Nursing Home', 'lakeside', 'Bina Mathew');
      const pending = await onboard('Hilltop Eye Care', 'hilltop', 'Chetan Kamath');
      const trial = await onboard('Riverside Diagnostics', 'riverside', 'Deepa Sinha');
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
      await sub(active, 'SUNTEK_MGT', 'active', 'Signed annual plan');
      await sub(active, 'SUNTEK_OPS', 'active', 'Signed annual plan');
      await call('PUT', `/platform/organizations/${idOf(trial)}/subscriptions/SUNTEK_OPS`, {
        status: 'trial',
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        reason: '30-day trial',
      });
      await sub(suspended, 'SUNTEK_MGT', 'active', 'Signed plan');
      // Owner invites: a new one-time link for the hospital still onboarding.
      const pendingOwner = await ownerOf(pending);
      if (pendingOwner)
        await call('POST', `/platform/organizations/${idOf(pending)}/invites`, {
          userId: pendingOwner,
        });
      await call('POST', `/platform/organizations/${idOf(suspended)}/suspend`, {
        reason: 'Payment overdue by 60 days',
      });
    });
  });

  // ---------------------------------------------------------------- admissions and beds (HMS P2)
  await section('wards, beds and admissions', async () => {
    const branchId = doctors.A.branch.id;
    const beds = {};
    await as('clinic', async () => {
      // 4 wards, 24 beds (the B13+ beds and the maternity ward hold the six-week history).
      const wards = [
        [
          'General Ward',
          'general',
          ['B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B13', 'B14', 'B15', 'B16'],
        ],
        ['ICU', 'icu', ['B07', 'B08', 'B09', 'B17', 'B18']],
        ['Private Room', 'private', ['B10', 'B11', 'B12', 'B19', 'B20']],
        ['Maternity Ward', 'general', ['M01', 'M02', 'M03', 'M04']],
        ['Emergency', 'emergency', ['E01', 'E02', 'E03', 'E04']],
      ];
      for (const [name, wardType, codes] of wards) {
        const ward = await call('POST', '/ipd/wards', { branchId, name, wardType });
        const made = await call('POST', '/ipd/beds', { wardId: ward.id, bedCodes: codes });
        for (const b of made.data) beds[b.bedCode] = b.id;
      }
      await call('PATCH', `/ipd/beds/${beds.B06}`, { status: 'maintenance' });
    });
    // [patient, bed, doctor, days ago admitted, discharged days ago or null, login]
    const stays = [
      ['Harish Bhat', 'B07', doctors.A, 3, null, 'doctor'],
      ['Gopal Krishnan', 'B01', doctors.B, 2, null, 'reception'],
      ['Sunita Patel', 'B10', doctors.C, 1, null, 'reception'],
      ['Rohit Sharma', 'B02', doctors.D, 0, null, 'clinic'],
      ['Arun Mishra', 'B03', doctors.B, 6, 2, 'doctor'],
      ['Meenal Desai', 'B11', doctors.C, 4, 1, 'clinic'],
    ];
    const DAY = 86_400_000;
    for (const [patient, bed, doctor, ago, dischargedAgo, login] of stays) {
      const admission = await as(login, () =>
        call(
          'POST',
          '/ipd/admissions',
          {
            patientId: P[patient],
            bedId: beds[bed],
            attendingDoctorId: doctor.id,
            ...(login === 'reception' ? {} : { admissionNotes: 'Observation and supportive care' }),
          },
          { 'Idempotency-Key': `seed-admit-${bed}-${P[patient].slice(0, 8)}` },
        ),
      );
      if (dischargedAgo !== null) {
        await as('doctor', () =>
          call('POST', `/ipd/admissions/${admission.id}/discharge`, {
            dischargeSummary: 'Recovered; follow-up in the outpatient clinic in one week',
          }),
        );
      }
      // Spread the stays over the past days (the API stamps "now"). Demo data only.
      const admittedAt = new Date(Date.now() - ago * DAY - 3 * 3_600_000);
      const endedAt = dischargedAgo === null ? null : new Date(Date.now() - dischargedAgo * DAY);
      await withSystem(db, async (trx) => {
        await trx('ipd_admissions')
          .where({ organization_id: org, id: admission.id })
          .update({
            admitted_at: admittedAt,
            bed_assigned_at: admittedAt,
            ...(endedAt ? { discharged_at: endedAt } : {}),
          });
        await trx('encounters')
          .where({ organization_id: org, id: admission.encounterId })
          .update({ started_at: admittedAt, ...(endedAt ? { ended_at: endedAt } : {}) });
      });
    }
  });

  // ---------------------------------------------------------------- billing and payments (HMS P3)
  await section('tax rules', async () => {
    // GST rates are data. These are the owner's sample rates (decision 2026-12-06), to be verified
    // with a tax adviser before real use; they apply from the start of the financial year.
    const fyStart = (() => {
      // Back far enough for the six weeks of history bills.
      const d = addDays(today, -60);
      const year = Number(d.slice(0, 4)) - (Number(d.slice(5, 7)) < 4 ? 1 : 0);
      return `${year}-04-01`;
    })();
    const source = 'Demo sample (owner 2026-12-06); verify with a tax adviser';
    const rates = [
      ['consultation', '0'],
      ['diagnostic', '0'],
      ['bed', '0'],
      ['procedure', '0'],
      ['pharmacy', '12'],
      ['other', '18'],
    ];
    await as('owner', async () => {
      for (const [category, ratePercent] of rates) {
        const rule = await call('POST', '/billing/tax-rules', {
          category,
          ratePercent,
          effectiveFrom: fyStart,
          sourceReference: source,
        });
        await call('POST', `/billing/tax-rules/${rule.id}/approve`);
      }
    });
  });

  // ---------------------------------------------------------------- pharmacy (HMS P4)
  await section('pharmacy stock', async () => {
    const branchId = doctors.A.branch.id;
    // [name, generic, form, strength, unit, reorder level, price, batches [no, expiry in days, qty, cost]]
    const medicines = [
      [
        'Paracetamol',
        'Acetaminophen',
        'tablet',
        '500 mg',
        'tablet',
        100,
        '2.00',
        [
          ['PCM-2611', 420, 500, '0.90'],
          ['PCM-2603', 140, 160, '0.85'],
        ],
      ],
      [
        'Amoxicillin',
        'Amoxicillin trihydrate',
        'capsule',
        '500 mg',
        'capsule',
        60,
        '9.50',
        [
          ['AMX-2604', 35, 24, '5.10'],
          ['AMX-2702', 330, 200, '5.20'],
        ],
      ],
      [
        'Azithromycin',
        'Azithromycin',
        'tablet',
        '500 mg',
        'tablet',
        30,
        '24.00',
        [['AZT-2701', 260, 90, '14.00']],
      ],
      [
        'Cetirizine',
        'Cetirizine hydrochloride',
        'tablet',
        '10 mg',
        'tablet',
        50,
        '3.50',
        [['CTZ-2612', 380, 300, '1.40']],
      ],
      [
        'Pantoprazole',
        'Pantoprazole sodium',
        'tablet',
        '40 mg',
        'tablet',
        60,
        '8.00',
        [['PAN-2605', 200, 240, '3.60']],
      ],
      [
        'Metformin',
        'Metformin hydrochloride',
        'tablet',
        '500 mg',
        'tablet',
        100,
        '2.50',
        [['MET-2608', 290, 400, '1.00']],
      ],
      [
        'Amlodipine',
        'Amlodipine besylate',
        'tablet',
        '5 mg',
        'tablet',
        60,
        '4.00',
        [['AML-2609', 310, 180, '1.60']],
      ],
      [
        'Atorvastatin',
        'Atorvastatin calcium',
        'tablet',
        '10 mg',
        'tablet',
        60,
        '7.50',
        [
          ['ATV-2607', 25, 40, '3.20'],
          ['ATV-2710', 400, 150, '3.30'],
        ],
      ],
      [
        'Ondansetron',
        'Ondansetron',
        'tablet',
        '4 mg',
        'tablet',
        30,
        '6.00',
        [['OND-2606', 240, 120, '2.40']],
      ],
      [
        'Ceftriaxone',
        'Ceftriaxone sodium',
        'injection',
        '1 g',
        'vial',
        20,
        '65.00',
        [
          ['CFX-2604', 50, 18, '38.00'],
          ['CFX-2703', 300, 40, '39.00'],
        ],
      ],
      [
        'Insulin glargine',
        'Insulin glargine',
        'injection',
        '100 IU/ml',
        'pen',
        10,
        '780.00',
        [['INS-2605', 150, 6, '610.00']],
      ],
      [
        'Salbutamol',
        'Salbutamol sulphate',
        'inhaler',
        '100 mcg',
        'inhaler',
        10,
        '150.00',
        [['SAL-2608', 260, 4, '105.00']],
      ],
      [
        'ORS',
        'Oral rehydration salts',
        'powder',
        '21 g',
        'sachet',
        40,
        '20.00',
        [['ORS-2609', 220, 12, '9.00']],
      ],
      [
        'Cough syrup',
        'Dextromethorphan',
        'syrup',
        '100 ml',
        'bottle',
        15,
        '95.00',
        [
          ['CS-2502', -12, 9, '48.00'],
          ['CS-2610', 280, 30, '50.00'],
        ],
      ],
      [
        'Ibuprofen',
        'Ibuprofen',
        'tablet',
        '400 mg',
        'tablet',
        60,
        '3.00',
        [
          ['IBU-2606', 18, 70, '1.10'],
          ['IBU-2709', 350, 150, '1.20'],
        ],
      ],
      [
        'Normal saline',
        'Sodium chloride 0.9 %',
        'infusion',
        '500 ml',
        'bottle',
        30,
        '45.00',
        [['NS-2608', 270, 80, '22.00']],
      ],
      [
        'Povidone iodine',
        'Povidone iodine',
        'ointment',
        '5 %',
        'tube',
        10,
        '60.00',
        [
          ['PVI-2601', -40, 6, '28.00'],
          ['PVI-2709', 330, 25, '30.00'],
        ],
      ],
      [
        'Vitamin D3',
        'Cholecalciferol',
        'powder',
        '60000 IU',
        'sachet',
        20,
        '35.00',
        [['VD3-2610', 300, 60, '15.00']],
      ],
      [
        'Diclofenac gel',
        'Diclofenac diethylamine',
        'cream',
        '1 %',
        'tube',
        10,
        '85.00',
        [['DCF-2611', 400, 0, '40.00']],
      ],
      [
        'Ciprofloxacin eye drops',
        'Ciprofloxacin',
        'drops',
        '0.3 %',
        'bottle',
        10,
        '40.00',
        [['CIP-2607', 210, 15, '18.00']],
      ],
      // Added for the six-week history (HMS density): everyday medicines with plenty of stock,
      // two low-stock injections and one more batch close to expiry.
      [
        'Domperidone',
        'Domperidone',
        'tablet',
        '10 mg',
        'tablet',
        50,
        '2.50',
        [
          ['DOM-2609', 280, 300, '0.95'],
          ['DOM-2702', 500, 200, '1.00'],
        ],
      ],
      [
        'Montelukast',
        'Montelukast sodium',
        'tablet',
        '10 mg',
        'tablet',
        40,
        '9.00',
        [['MNT-2611', 360, 200, '4.10']],
      ],
      [
        'Losartan',
        'Losartan potassium',
        'tablet',
        '50 mg',
        'tablet',
        60,
        '6.50',
        [
          ['LOS-2610', 330, 250, '2.80'],
          ['LOS-2707', 480, 150, '2.90'],
        ],
      ],
      [
        'Glimepiride',
        'Glimepiride',
        'tablet',
        '1 mg',
        'tablet',
        60,
        '4.50',
        [
          ['GLM-2608', 300, 220, '1.90'],
          ['GLM-2703', 470, 150, '2.00'],
        ],
      ],
      [
        'Calcium carbonate',
        'Calcium carbonate with vitamin D3',
        'tablet',
        '500 mg',
        'tablet',
        80,
        '3.00',
        [
          ['CAL-2612', 400, 400, '1.20'],
          ['CAL-2705', 520, 400, '1.25'],
        ],
      ],
      [
        'Ferrous sulphate',
        'Ferrous sulphate with folic acid',
        'tablet',
        '200 mg',
        'tablet',
        80,
        '1.50',
        [
          ['FER-2610', 350, 300, '0.55'],
          ['FER-2704', 500, 300, '0.60'],
        ],
      ],
      [
        'Levocetirizine',
        'Levocetirizine dihydrochloride',
        'tablet',
        '5 mg',
        'tablet',
        40,
        '4.00',
        [
          ['LCZ-2611', 380, 200, '1.60'],
          ['LCZ-2705', 500, 100, '1.70'],
        ],
      ],
      [
        'Aceclofenac',
        'Aceclofenac',
        'tablet',
        '100 mg',
        'tablet',
        60,
        '5.00',
        [
          ['ACF-2609', 290, 250, '2.10'],
          ['ACF-2704', 470, 150, '2.20'],
        ],
      ],
      [
        'Metronidazole',
        'Metronidazole',
        'tablet',
        '400 mg',
        'tablet',
        50,
        '2.20',
        [
          ['MTZ-2610', 320, 200, '0.90'],
          ['MTZ-2703', 460, 150, '0.95'],
        ],
      ],
      [
        'Doxycycline',
        'Doxycycline hyclate',
        'capsule',
        '100 mg',
        'capsule',
        40,
        '6.00',
        [
          ['DOX-2605', 40, 30, '2.70'],
          ['DOX-2708', 380, 100, '2.80'],
        ],
      ],
      [
        'Prednisolone',
        'Prednisolone',
        'tablet',
        '10 mg',
        'tablet',
        40,
        '2.80',
        [['PRD-2610', 330, 150, '1.10']],
      ],
      [
        'Lactulose',
        'Lactulose',
        'syrup',
        '100 ml',
        'bottle',
        15,
        '140.00',
        [['LAC-2609', 270, 30, '75.00']],
      ],
      [
        'Salbutamol nebules',
        'Salbutamol sulphate',
        'other',
        '2.5 mg',
        'respule',
        40,
        '12.00',
        [['SBN-2608', 250, 120, '5.50']],
      ],
      [
        'Insulin regular',
        'Human insulin (regular)',
        'injection',
        '40 IU/ml',
        'vial',
        10,
        '165.00',
        [['INR-2606', 200, 4, '120.00']],
      ],
      [
        'Enoxaparin',
        'Enoxaparin sodium',
        'injection',
        '40 mg',
        'syringe',
        15,
        '320.00',
        [['ENX-2607', 230, 8, '240.00']],
      ],
      [
        'Ringer lactate',
        'Compound sodium lactate',
        'infusion',
        '500 ml',
        'bottle',
        30,
        '55.00',
        [
          ['RL-2609', 280, 120, '26.00'],
          ['RL-2702', 430, 100, '27.00'],
        ],
      ],
      [
        'Dextrose',
        'Dextrose 5 %',
        'infusion',
        '500 ml',
        'bottle',
        30,
        '48.00',
        [['DX5-2609', 300, 100, '23.00']],
      ],
      [
        'Aspirin',
        'Acetylsalicylic acid',
        'tablet',
        '75 mg',
        'tablet',
        60,
        '1.20',
        [
          ['ASP-2611', 390, 300, '0.40'],
          ['ASP-2708', 600, 200, '0.42'],
        ],
      ],
      [
        'Clopidogrel',
        'Clopidogrel bisulfate',
        'tablet',
        '75 mg',
        'tablet',
        40,
        '7.00',
        [['CLP-2610', 340, 150, '3.00']],
      ],
      [
        'Levothyroxine',
        'Levothyroxine sodium',
        'tablet',
        '50 mcg',
        'tablet',
        60,
        '1.80',
        [['LVT-2612', 420, 300, '0.70']],
      ],
      [
        'Cefixime',
        'Cefixime',
        'tablet',
        '200 mg',
        'tablet',
        40,
        '11.00',
        [
          ['CFM-2609', 300, 120, '5.20'],
          ['CFM-2706', 450, 80, '5.40'],
        ],
      ],
      [
        'Chlorhexidine mouthwash',
        'Chlorhexidine gluconate',
        'other',
        '0.2 %',
        'bottle',
        10,
        '95.00',
        [['CHX-2610', 310, 24, '48.00']],
      ],
    ];
    const ids = medIds;
    const batchIds = {};
    let n = 0;
    await as('pharmacy', async () => {
      for (const [
        name,
        genericName,
        form,
        strength,
        unit,
        reorderLevel,
        salePrice,
        batches,
      ] of medicines) {
        const item = await call('POST', '/pharmacy/items', {
          branchId,
          name,
          genericName,
          form,
          strength,
          unit,
          reorderLevel,
          salePrice,
        });
        ids[name] = item.id;
        for (const [batchNo, days, qty, purchaseCost] of batches) {
          if (qty === 0) continue; // received and finished: see the adjustment below
          // An expired batch cannot be received; it is received in date and back-dated below.
          const expiryDate = addDays(today, days > 0 ? days : 30);
          const got = await call(
            'POST',
            `/pharmacy/items/${item.id}/batches`,
            { batchNo, expiryDate, quantity: qty, purchaseCost },
            { 'Idempotency-Key': `seed-rcv-${batchNo}-${n++}` },
          );
          batchIds[batchNo] = got.batchId;
        }
      }
      // A tube batch counted short, and one finished batch (out of stock item).
      const gel = await call(
        'POST',
        `/pharmacy/items/${ids['Diclofenac gel']}/batches`,
        {
          batchNo: 'DCF-2611',
          expiryDate: addDays(today, 400),
          quantity: 3,
          purchaseCost: '40.00',
        },
        { 'Idempotency-Key': 'seed-rcv-DCF-2611' },
      );
      await call(
        'POST',
        `/pharmacy/batches/${gel.batchId}/adjust`,
        { change: -3, reason: 'Tubes found damaged at stock count' },
        { 'Idempotency-Key': 'seed-adj-DCF-2611' },
      );
      await call(
        'POST',
        `/pharmacy/batches/${batchIds['PCM-2603']}/adjust`,
        { change: -4, reason: 'Strips torn during unpacking' },
        { 'Idempotency-Key': 'seed-adj-PCM-2603' },
      );
    });
    // Back-date the two expired batches (demo data only; the API never receives expired stock).
    const DAY = 86_400_000;
    for (const [batchNo, days] of [
      ['CS-2502', -12],
      ['PVI-2601', -40],
    ]) {
      await withSystem(db, (trx) =>
        trx('inventory_batches')
          .where({ organization_id: org, id: batchIds[batchNo] })
          .update({
            expiry_date: addDays(today, days),
            received_at: new Date(Date.now() + (days - 300) * DAY),
          }),
      );
    }
    // The older expired one is written off; the cough syrup batch stays on the alert list.
    await as('pharmacy2', () =>
      call(
        'POST',
        `/pharmacy/batches/${batchIds['PVI-2601']}/expire`,
        { reason: 'Past expiry; sent back to the distributor' },
        { 'Idempotency-Key': 'seed-exp-PVI-2601' },
      ),
    );
    // Stock arrived over the past months (the API stamps "now"): receipts 50–110 days back and the
    // stock-count adjustments 46 days back, before the six weeks of dispensing. Demo data only.
    await withSystem(db, async (trx) => {
      const fresh = await trx('inventory_batches')
        .where({ organization_id: org })
        .whereNotIn('batch_no', ['CS-2502', 'PVI-2601'])
        .orderBy('batch_no')
        .select('id');
      await trx.raw(
        'ALTER TABLE inventory_movements DISABLE TRIGGER inventory_movements_immutable',
      );
      for (const [i, b] of fresh.entries()) {
        await trx('inventory_batches')
          .where({ organization_id: org, id: b.id })
          .update({ received_at: new Date(Date.now() - (50 + ((i * 7) % 60)) * DAY) });
      }
      await trx.raw(
        `UPDATE inventory_movements m SET created_at = CASE m.movement_type
            WHEN 'receive' THEN b.received_at
            ELSE ?::timestamptz END
           FROM inventory_batches b
          WHERE b.organization_id = m.organization_id AND b.id = m.batch_id
            AND m.organization_id = ? AND m.movement_type IN ('receive', 'adjust')`,
        [new Date(Date.now() - 46 * DAY), org],
      );
      await trx.raw('ALTER TABLE inventory_movements ENABLE TRIGGER inventory_movements_immutable');
    });
  });

  // ---------------------------------------------------------------- lab and radiology (HMS P5)
  await section('lab tests', async () => {
    // Reference ranges are sample values for training, plausible but not from a laboratory.
    const SAMPLE = 'Sample reference ranges for training; verify with the laboratory before use';
    const n = (name, unit, refLow, refHigh) => ({
      name,
      unit,
      refLow,
      refHigh,
      refText:
        refLow && refHigh ? `${refLow}–${refHigh}` : refHigh ? `≤ ${refHigh}` : `≥ ${refLow}`,
    });
    const txt = (name, refText) => ({ name, valueType: 'text', refText });
    // [code, name, sample, price, parameters]
    const labTestDefs = [
      [
        'CBC',
        'Complete blood count',
        'Blood (EDTA)',
        '350',
        [
          n('Haemoglobin', 'g/dL', '13.0', '17.0'),
          n('Total WBC count', '10^3/µL', '4.0', '11.0'),
          n('Platelet count', '10^3/µL', '150', '410'),
          n('RBC count', '10^6/µL', '4.5', '5.5'),
          n('Haematocrit', '%', '40', '50'),
        ],
      ],
      [
        'FBS',
        'Fasting blood sugar',
        'Blood (fluoride)',
        '120',
        [n('Glucose, fasting', 'mg/dL', '70', '99')],
      ],
      [
        'PPBS',
        'Post-prandial blood sugar',
        'Blood (fluoride)',
        '120',
        [n('Glucose, 2 hours', 'mg/dL', '70', '139')],
      ],
      [
        'HBA1C',
        'HbA1c (glycated haemoglobin)',
        'Blood (EDTA)',
        '450',
        [n('HbA1c', '%', '4.0', '5.6')],
      ],
      [
        'LIPID',
        'Lipid profile',
        'Serum (fasting)',
        '600',
        [
          n('Total cholesterol', 'mg/dL', null, '200'),
          n('Triglycerides', 'mg/dL', null, '150'),
          n('HDL cholesterol', 'mg/dL', '40', null),
          n('LDL cholesterol', 'mg/dL', null, '100'),
        ],
      ],
      [
        'LFT',
        'Liver function tests',
        'Serum',
        '650',
        [
          n('Total bilirubin', 'mg/dL', '0.2', '1.2'),
          n('ALT (SGPT)', 'U/L', '7', '56'),
          n('AST (SGOT)', 'U/L', '10', '40'),
          n('Alkaline phosphatase', 'U/L', '44', '147'),
          n('Albumin', 'g/dL', '3.5', '5.0'),
        ],
      ],
      [
        'KFT',
        'Kidney function tests',
        'Serum',
        '600',
        [
          n('Urea', 'mg/dL', '15', '40'),
          n('Creatinine', 'mg/dL', '0.6', '1.2'),
          n('Uric acid', 'mg/dL', '3.5', '7.2'),
          n('Sodium', 'mmol/L', '135', '145'),
          n('Potassium', 'mmol/L', '3.5', '5.1'),
        ],
      ],
      [
        'URINE-RE',
        'Urine routine examination',
        'Urine',
        '200',
        [
          txt('Colour', 'Pale yellow'),
          txt('Appearance', 'Clear'),
          n('pH', null, '4.5', '8.0'),
          n('Specific gravity', null, '1.005', '1.030'),
          txt('Protein', 'Nil'),
          txt('Sugar', 'Nil'),
          n('Pus cells', '/hpf', '0', '5'),
        ],
      ],
      [
        'TFT',
        'Thyroid profile (T3, T4, TSH)',
        'Serum',
        '700',
        [
          n('T3', 'ng/dL', '80', '200'),
          n('T4', 'µg/dL', '5.1', '14.1'),
          n('TSH', 'µIU/mL', '0.4', '4.0'),
        ],
      ],
      [
        'ESR',
        'Erythrocyte sedimentation rate',
        'Blood (citrate)',
        '150',
        [n('ESR', 'mm/h', '0', '20')],
      ],
      ['CRP', 'C-reactive protein', 'Serum', '400', [n('CRP', 'mg/L', '0', '5')]],
      ['DENGUE-NS1', 'Dengue NS1 antigen', 'Serum', '600', [txt('NS1 antigen', 'Negative')]],
      [
        'WIDAL',
        'Widal test',
        'Serum',
        '250',
        [txt('S. Typhi O', 'Below 1:80'), txt('S. Typhi H', 'Below 1:160')],
      ],
      ['VITD', 'Vitamin D (25-OH)', 'Serum', '1200', [n('25-OH vitamin D', 'ng/mL', '30', '100')]],
      [
        'MALARIA',
        'Malaria antigen (rapid)',
        'Blood (EDTA)',
        '350',
        [txt('P. falciparum', 'Negative'), txt('P. vivax', 'Negative')],
      ],
    ];
    const radiologyTests = [
      ['XR-CHEST', 'X-ray chest PA view', 'xray', '450'],
      ['XR-KNEE', 'X-ray knee AP and lateral', 'xray', '500'],
      ['USG-ABD', 'Ultrasound abdomen and pelvis', 'ultrasound', '1200'],
      ['CT-HEAD', 'CT head (plain)', 'ct', '2800'],
      ['MRI-LS', 'MRI lumbar spine', 'mri', '6500'],
      ['ECG', 'ECG (12-lead)', 'other', '300'],
    ];
    const tests = labTests;
    await as('clinic', async () => {
      for (const [code, name, sampleType, price, parameters] of labTestDefs) {
        tests[code] = await call('POST', '/lab/tests', {
          code,
          name,
          kind: 'lab',
          sampleType,
          price,
          description: SAMPLE,
          parameters,
        });
      }
      for (const [code, name, modality, price] of radiologyTests) {
        tests[code] = await call('POST', '/lab/tests', {
          code,
          name,
          kind: 'radiology',
          modality,
          price,
        });
      }
    });
  });

  // ---------------------------------------------------------------- nursing station (HMS P6)
  await section('nursing alert ranges', async () => {
    // SAMPLE alert ranges for training only: each hospital's clinical team sets its own (the
    // software has no built-in thresholds and calculates no score).
    await as('clinic', () =>
      call('PUT', '/nursing/ranges', {
        ranges: [
          { vital: 'temperature', low: '36.1', high: '37.8' },
          { vital: 'pulse', low: 60, high: 100 },
          { vital: 'resp_rate', low: 12, high: 20 },
          { vital: 'bp_systolic', low: 90, high: 140 },
          { vital: 'bp_diastolic', low: 60, high: 90 },
          { vital: 'spo2', low: 94, high: null },
          { vital: 'pain_score', low: null, high: 3 },
          { vital: 'blood_sugar', low: 70, high: 180 },
        ],
        note: 'Sample ranges for training; set by your clinical team',
      }),
    );
  });

  // ---------------------------------------------------------------- hospital history (HMS density)
  // About six weeks of admissions, ward rounds, outpatient visits, lab work, dispensing and bills,
  // through the real API and back-dated afterwards (see sample-seed-hms.js). Runs after the master
  // data (tax rules, medicines, tests, alert ranges) and before today's scenarios below.
  await section('hospital history', async () => {
    const history = await seedHmsHistory({
      call,
      as,
      db,
      org,
      today,
      doctors,
      patients: P,
      medIds,
      labTests,
    });
    warnings.push(...history.warnings.map((w) => `hospital history: ${w}`));
  });

  await section('bills and payments', async () => {
    const admissions = await as('clinic', () =>
      call('GET', '/ipd/admissions?status=all&limit=200'),
    );
    const stayOf = (name) =>
      admissions.data.find((a) => a.patient.fullName === name && a.status !== 'transferred');
    const branchId = doctors.A.branch.id;
    const line = (category, description, unitPrice, quantity = '1', daysAgo = 0) => ({
      category,
      description,
      unitPrice,
      quantity,
      serviceDate: addDays(today, -daysAgo),
    });
    // [patient, inpatient?, lines, end state, payments [amount, method, reference], login, days ago]
    const bills = [
      [
        'Harish Bhat',
        true,
        [
          line('bed', 'ICU bed (per day)', '4500', '3', 3),
          line('procedure', 'Central line insertion', '3500', '1', 3),
          line('pharmacy', 'IV antibiotics (3 days)', '840.50', '3', 2),
          line('diagnostic', 'Arterial blood gas', '900', '2', 2),
        ],
        'draft',
        [],
        'reception',
        3,
      ],
      [
        'Gopal Krishnan',
        true,
        [
          line('bed', 'General ward bed (per day)', '1500', '2', 2),
          line('consultation', 'Physician round', '600', '2', 1),
        ],
        'draft',
        [],
        'reception',
        2,
      ],
      [
        'Sunita Patel',
        true,
        [line('bed', 'Private room (per day)', '3000', '1', 1)],
        'draft',
        [],
        'clinic',
        1,
      ],
      [
        'Arun Mishra',
        true,
        [
          line('bed', 'General ward bed (per day)', '1500', '4', 6),
          line('consultation', 'Physician round', '600', '4', 5),
          line('pharmacy', 'Discharge medicines', '420', '1', 2),
          line('other', 'Medical records copy', '150', '1', 2),
        ],
        'finalized',
        [
          ['5000', 'cash', null],
          ['4047.40', 'upi', 'UPI-48213907'],
        ],
        'reception',
        6,
      ],
      [
        'Meenal Desai',
        true,
        [
          line('bed', 'Private room (per day)', '3000', '3', 4),
          line('diagnostic', 'Complete blood count', '450', '1', 4),
          line('other', 'Attendant meals', '250', '3', 2),
        ],
        'finalized',
        [['6000', 'card', 'CARD-7731']],
        'clinic',
        4,
      ],
      [
        'Asha Rao',
        false,
        [
          line('consultation', 'OPD consultation', '500', '1', 1),
          line('diagnostic', 'Thyroid profile', '800', '1', 1),
        ],
        'finalized',
        [['1300', 'upi', 'UPI-30019245']],
        'reception',
        1,
      ],
      [
        'Fatima Khan',
        false,
        [line('consultation', 'OPD consultation', '700', '1', 0)],
        'finalized',
        [],
        'reception',
        0,
      ],
      [
        'Neha Gupta',
        false,
        [
          line('consultation', 'OPD consultation', '500', '1', 2),
          line('pharmacy', 'Antacid tablets', '95', '2', 2),
        ],
        'cancelled',
        [],
        'reception',
        2,
      ],
      [
        'Tanvi Chopra',
        false,
        [
          line('consultation', 'OPD consultation', '700', '1', 1),
          line('pharmacy', 'Vitamin D3 sachets', '60', '4', 1),
          line('consultation', 'Follow-up discount', '-200', '1', 1),
        ],
        'finalized',
        [['768.80', 'cash', null]],
        'reception',
        1,
      ],
    ];
    const DAY = 86_400_000;
    for (const [patient, inpatient, lines, state, payments, login, ago] of bills) {
      const stay = inpatient ? stayOf(patient) : null;
      const bill = await as(login, async () => {
        const opened = await call(
          'POST',
          '/billing/bills',
          stay
            ? { patientId: P[patient], admissionId: stay.id }
            : { patientId: P[patient], branchId },
        );
        for (const l of lines) await call('POST', `/billing/bills/${opened.id}/lines`, l);
        if (state === 'finalized') await call('POST', `/billing/bills/${opened.id}/finalize`);
        if (state === 'cancelled') {
          await call('POST', `/billing/bills/${opened.id}/cancel`, {
            reason: 'Opened twice; charges billed on the next visit',
          });
        }
        return opened;
      });
      for (const [i, [amount, method, reference]] of payments.entries()) {
        await as('reception', () =>
          call(
            'POST',
            `/billing/bills/${bill.id}/payments`,
            { amount, method, reference },
            { 'Idempotency-Key': `seed-pay-${bill.id.slice(0, 8)}-${i}` },
          ),
        );
      }
      // Spread the bills over the past days (the API stamps "now"). Demo data only; lines and
      // payments are append-only and keep today's time.
      const openedAt = new Date(Date.now() - ago * DAY - 2 * 3_600_000);
      await withSystem(db, (trx) =>
        trx('patient_bills')
          .where({ organization_id: org, id: bill.id })
          .update({
            created_at: openedAt,
            ...(state === 'finalized'
              ? { finalized_at: new Date(openedAt.getTime() + 3_600_000) }
              : {}),
          }),
      );
    }
  });

  await section('pharmacy dispenses', async () => {
    const ids = medIds;
    // Dispenses through the real API: each one lands on the patient's open bill with 12 % GST.
    const dispenses = [
      ['pharmacy', 'Harish Bhat', 'Ceftriaxone', 3],
      ['pharmacy', 'Harish Bhat', 'Pantoprazole', 6],
      ['pharmacy', 'Gopal Krishnan', 'Paracetamol', 10],
      ['pharmacy2', 'Gopal Krishnan', 'Amlodipine', 10],
      ['pharmacy', 'Sunita Patel', 'Ondansetron', 4],
      ['pharmacy2', 'Asha Rao', 'Cetirizine', 10],
      ['pharmacy', 'Fatima Khan', 'Amoxicillin', 20],
      ['pharmacy2', 'Rohit Sharma', 'Metformin', 30],
      ['pharmacy2', 'Rohit Sharma', 'Atorvastatin', 15],
      ['pharmacy', 'Tanvi Chopra', 'ORS', 4],
      ['pharmacy', 'Manoj Patel', 'Azithromycin', 3],
      ['pharmacy2', 'Neha Gupta', 'Ibuprofen', 10],
    ];
    for (const [i, [login, patient, medicine, quantity]] of dispenses.entries()) {
      await as(login, () =>
        call(
          'POST',
          '/pharmacy/dispenses',
          { patientId: P[patient], itemId: ids[medicine], quantity },
          { 'Idempotency-Key': `seed-disp-${i}-${medicine.replace(/\W/g, '')}` },
        ),
      );
    }
  });

  await section('lab orders and results', async () => {
    const branchId = doctors.A.branch.id;
    const tests = labTests;
    const admissions = await as('clinic', () =>
      call('GET', '/ipd/admissions?status=all&limit=200'),
    );
    const inHospital = (name) =>
      admissions.data.find((a) => a.patient.fullName === name && a.status === 'admitted')?.id;
    // [orderer, patient, codes, priority, final status, lab values or [findings, impression]]
    // A value written { value, abnormal: true } is a text result marked abnormal.
    const orders = [
      [
        'doctor',
        'Harish Bhat',
        ['CBC'],
        'urgent',
        'released',
        ['10.8', '14.2', '180', '4.1', '33'],
      ],
      ['doctor', 'Harish Bhat', ['KFT'], 'urgent', 'resulted', ['48', '1.6', '6.1', '138', '4.2']],
      ['doctor2', 'Gopal Krishnan', ['LIPID'], 'routine', 'released', ['238', '190', '36', '152']],
      ['doctor2', 'Gopal Krishnan', ['HBA1C'], 'routine', 'released', ['7.4']],
      [
        'reception',
        'Asha Rao',
        ['CBC'],
        'routine',
        'released',
        ['13.8', '7.2', '260', '4.8', '42'],
      ],
      ['doctor', 'Fatima Khan', ['TFT'], 'routine', 'in_progress'],
      ['doctor', 'Rohit Sharma', ['FBS'], 'routine', 'sample_collected'],
      ['reception', 'Tanvi Chopra', ['URINE-RE'], 'routine', 'ordered'],
      ['doctor', 'Manoj Patel', ['LFT'], 'urgent', 'resulted', ['2.4', '88', '72', '120', '3.9']],
      [
        'doctor2',
        'Neha Gupta',
        ['DENGUE-NS1'],
        'urgent',
        'released',
        [{ value: 'Positive', abnormal: true }],
      ],
      ['reception', 'Sunita Patel', ['VITD'], 'routine', 'ordered'],
      [
        'doctor',
        'Kabir Rao',
        ['XR-CHEST'],
        'routine',
        'released',
        [
          'Lung fields are clear. No consolidation or effusion. Cardiac silhouette and domes of diaphragm are normal. Bony thorax intact.',
          'No active cardiopulmonary disease.',
        ],
      ],
      [
        'doctor2',
        'Zoya Ansari',
        ['USG-ABD'],
        'routine',
        'resulted',
        [
          'Liver normal in size with mildly increased echogenicity. Gall bladder, pancreas, spleen and both kidneys normal. No free fluid.',
          'Grade I fatty liver.',
        ],
      ],
      ['doctor', 'Arun Mishra', ['CT-HEAD'], 'urgent', 'in_progress'],
      ['reception', 'Tanvi Chopra', ['ESR'], 'routine', 'cancelled'],
      ['reception', 'Priya Sharma', ['CBC', 'CRP'], 'routine', 'ordered'],
    ];
    const STEPS = {
      lab: ['collect', 'start', 'result', 'release'],
      radiology: ['start', 'result', 'release'],
    };
    const todaysOrders = [];
    const REACHED = {
      collect: 'sample_collected',
      start: 'in_progress',
      result: 'resulted',
      release: 'released',
    };
    for (const [i, [login, patient, codes, priority, status, data]] of orders.entries()) {
      const admissionId = inHospital(patient);
      const placed = await as(login, () =>
        call(
          'POST',
          '/lab/orders',
          {
            patientId: P[patient],
            ...(admissionId ? { admissionId } : { branchId }),
            testIds: codes.map((c) => tests[c].id),
            priority,
          },
          { 'Idempotency-Key': `seed-lab-${i}-${codes.join('-')}` },
        ),
      );
      const tech = i % 2 ? 'lab2' : 'lab';
      todaysOrders.push(...placed.data.map((o) => o.id));
      for (const o of placed.data) {
        if (status === 'cancelled') {
          await as(login, () =>
            call('POST', `/lab/orders/${o.id}/cancel`, {
              reason: 'Patient will come back fasting tomorrow',
            }),
          );
          continue;
        }
        for (const step of STEPS[o.kind]) {
          if (status === 'ordered') break;
          if (step === 'result') {
            const test = tests[o.test.code];
            const body =
              o.kind === 'radiology'
                ? { findings: data[0], impression: data[1] }
                : {
                    values: test.parameters.map((prm, k) =>
                      typeof data[k] === 'object'
                        ? { parameterId: prm.id, ...data[k] }
                        : { parameterId: prm.id, value: data[k] },
                    ),
                  };
            await as(tech, () => call('PUT', `/lab/orders/${o.id}/result`, body));
          } else {
            await as(tech, () => call('POST', `/lab/orders/${o.id}/${step}`));
          }
          if (REACHED[step] === status) break;
        }
      }
    }
    // Today's orders were placed over the last few hours, and results take time (the API stamps
    // "now", which would show a turnaround of zero). Demo data only.
    await withSystem(db, async (trx) => {
      await trx.raw('ALTER TABLE diagnostic_orders DISABLE TRIGGER diagnostic_orders_final');
      await trx.raw('ALTER TABLE diagnostic_results DISABLE TRIGGER diagnostic_results_final');
      for (const [i, id] of todaysOrders.entries()) {
        const t = Date.now() - (150 + i * 8) * 60_000;
        const after = (minutes) => trx.raw('?::timestamptz', [new Date(t + minutes * 60_000)]);
        const step = (column, minutes) =>
          trx.raw(`CASE WHEN ${column} IS NULL THEN NULL ELSE ?::timestamptz END`, [
            new Date(t + minutes * 60_000),
          ]);
        await trx('diagnostic_orders')
          .where({ organization_id: org, id })
          .update({
            ordered_at: new Date(t),
            sample_collected_at: step('sample_collected_at', 20),
            started_at: step('started_at', 45),
            resulted_at: step('resulted_at', 110),
            released_at: step('released_at', 140),
            cancelled_at: step('cancelled_at', 25),
            updated_at: after(140),
          });
        await trx('diagnostic_results')
          .where({ organization_id: org, order_id: id })
          .update({
            entered_at: new Date(t + 110 * 60_000),
            updated_at: new Date(t + 110 * 60_000),
          });
      }
      await trx.raw('ALTER TABLE diagnostic_results ENABLE TRIGGER diagnostic_results_final');
      await trx.raw('ALTER TABLE diagnostic_orders ENABLE TRIGGER diagnostic_orders_final');
    });
  });

  await section('nursing observations', async () => {
    const HOUR = 3_600_000;
    // A smooth, repeatable wobble so the readings look taken by hand.
    const wob = (i, k, amp) => Math.round(Math.sin(i * 1.7 + k) * amp);
    const t1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
    // [hours between rounds, readings for round i at progress p (0 = admission, 1 = now)]
    const plans = {
      // ICU: febrile with a fast pulse and low SpO2 on arrival, settling over three days.
      'Harish Bhat': [
        2,
        (i, p) => ({
          temperatureC: t1(38.9 - 2 * p + wob(i, 1, 2) / 10),
          pulse: 124 - Math.round(44 * p) + wob(i, 2, 4),
          respRate: 24 - Math.round(7 * p) + wob(i, 3, 1),
          bpSystolic: 132 + wob(i, 4, 8),
          bpDiastolic: 84 + wob(i, 5, 5),
          spo2: 91 + Math.round(6 * p) + wob(i, 6, 1),
          painScore: Math.max(0, 6 - Math.round(5 * p)),
          ...(i % 3 === 0
            ? { bloodSugar: 214 - Math.round(80 * p) + wob(i, 7, 6), intakeMl: 450, outputMl: 320 }
            : {}),
          ...(i === 0 ? { note: 'Febrile on arrival; tepid sponging, doctor informed' } : {}),
          ...(i === 12 ? { note: 'Resting comfortably; oxygen by nasal prongs continued' } : {}),
        }),
      ],
      // General ward: SpO2 below range on the first day, then in range.
      'Gopal Krishnan': [
        4,
        (i, p) => ({
          temperatureC: t1(37 + wob(i, 1, 3) / 10),
          pulse: 88 + wob(i, 2, 6),
          respRate: 18 + wob(i, 3, 2),
          bpSystolic: 124 + wob(i, 4, 6),
          bpDiastolic: 80 + wob(i, 5, 4),
          spo2: p < 0.4 ? 92 + wob(i, 6, 1) : 96 + wob(i, 6, 1),
          painScore: 2,
          ...(i === 1 ? { note: 'Breathless on walking to the washroom; propped up' } : {}),
        }),
      ],
      // Private room: blood pressure above range, coming down.
      'Sunita Patel': [
        4,
        (i, p) => ({
          temperatureC: t1(36.8 + wob(i, 1, 2) / 10),
          pulse: 84 + wob(i, 2, 5),
          respRate: 16 + wob(i, 3, 1),
          bpSystolic: 160 - Math.round(14 * p) + wob(i, 4, 4),
          bpDiastolic: 98 - Math.round(6 * p) + wob(i, 5, 3),
          spo2: 98,
          painScore: 3,
          ...(i === 0 ? { note: 'Headache; BP reported to the duty doctor' } : {}),
        }),
      ],
      // Admitted today, stable.
      'Rohit Sharma': [
        2,
        (i) => ({
          temperatureC: t1(36.9 + wob(i, 1, 1) / 10),
          pulse: 78 + wob(i, 2, 4),
          respRate: 16,
          bpSystolic: 118 + wob(i, 4, 4),
          bpDiastolic: 76 + wob(i, 5, 3),
          spo2: 98,
          painScore: 1,
          ...(i === 0 ? { note: 'Admitted for observation; settled in the ward' } : {}),
        }),
      ],
    };
    const ward = await as('nurse', () => call('GET', '/nursing/patients'));
    const recorded = {};
    for (const { admission } of ward.data) {
      const plan = plans[admission.patient.fullName];
      if (!plan) continue;
      const [every, readings] = plan;
      const start = new Date(admission.admittedAt).getTime() + 20 * 60_000;
      const end = Date.now() - 10 * 60_000;
      const span = Math.max(1, end - start);
      for (let i = 0, at = start; at <= end; i += 1, at += every * HOUR) {
        // Nisha and Pooja take turns.
        const nurse = i % 2 ? 'nurse2' : 'nurse';
        const obs = await as(nurse, () =>
          call(
            'POST',
            `/nursing/admissions/${admission.id}/observations`,
            { ...readings(i, (at - start) / span), recordedAt: new Date(at).toISOString() },
            { 'Idempotency-Key': `seed-obs-${admission.id.slice(0, 8)}-${i}` },
          ),
        );
        (recorded[admission.patient.fullName] ??= []).push(obs);
      }
    }
    // A typing error corrected with a reason (the original stays in the chart, marked corrected).
    const gopal = recorded['Gopal Krishnan'];
    if (gopal?.length >= 3) {
      const last = gopal[gopal.length - 1];
      const typo = await as('nurse', () =>
        call(
          'POST',
          `/nursing/admissions/${last.admissionId}/observations`,
          { pulse: 188, spo2: 97, recordedAt: last.recordedAt },
          { 'Idempotency-Key': `seed-obs-typo-${last.id.slice(0, 8)}` },
        ),
      );
      await as('nurse', () =>
        call(
          'POST',
          `/nursing/observations/${typo.id}/correct`,
          { pulse: 88, spo2: 97, reason: 'Typing error: pulse is 88' },
          { 'Idempotency-Key': `seed-obs-fix-${typo.id.slice(0, 8)}` },
        ),
      );
    }
  });

  // Entry times: the API stamps "now"; in the demo each reading looks entered a few minutes after it
  // was taken. Readings are append-only (trigger), so the trigger is switched off for this one
  // update inside the transaction. Demo data only.
  await section('nursing entry times', async () => {
    await withSystem(db, async (trx) => {
      await trx.raw(
        'ALTER TABLE nursing_observations DISABLE TRIGGER nursing_observations_append_only',
      );
      await trx('nursing_observations')
        .where({ organization_id: org })
        .update({
          created_at: trx.raw(
            "LEAST(now(), recorded_at + CASE WHEN corrects_id IS NULL THEN interval '6 minutes' ELSE interval '25 minutes' END)",
          ),
        });
      await trx.raw(
        'ALTER TABLE nursing_observations ENABLE TRIGGER nursing_observations_append_only',
      );
    });
  });

  // ---------------------------------------------------------------- consultations (HMS P7)
  // Fictional, generic clinical text written "by" the seeded doctors through the real API. No
  // real person or case; the medicines are the demo pharmacy's items, not prescribing guidance.
  await section('consultation notes and prescriptions', async () => {
    const stock = await as('doctor', () => call('GET', '/pharmacy/items?status=all'));
    const med = (name) => stock.data.find((i) => i.name === name)?.id ?? null;
    const rx = (name, dose, frequency, duration, quantity, instructions = null) => ({
      medicineName: name,
      inventoryItemId: med(name.split(' ')[0]),
      dose,
      frequency,
      duration,
      route: 'oral',
      instructions,
      quantity,
    });
    // [login, patient, where (queue | ward), note sections, prescription lines, sign?]
    const visits = [
      [
        'doctor',
        'Harish Bhat',
        'queue',
        {
          chiefComplaint: 'Fever with body ache for two days',
          history: 'No cough or breathlessness reported at this visit. Eating less than usual.',
          examination: 'Warm to touch, otherwise comfortable. Chest clear on listening.',
          assessment: 'Acute febrile illness, likely viral',
          icd10Code: 'R50.9',
          plan: 'Fluids and rest. Blood tests ordered. Review if fever persists beyond three days.',
          followUpDate: addDays(today, 3),
        },
        {
          notes: 'Drink plenty of fluids; return earlier if unwell.',
          items: [
            rx(
              'Paracetamol 500 mg',
              '1 tablet',
              'every 6 hours if fever',
              '3 days',
              10,
              'after food',
            ),
            rx('Pantoprazole 40 mg', '1 tablet', 'once daily before breakfast', '5 days', 5),
          ],
        },
        true,
      ],
      [
        'doctor',
        'Meenal Desai',
        'queue',
        {
          chiefComplaint: 'Follow-up after discharge',
          history: 'Feels better since going home. Sleeping well.',
        },
        null,
        false,
      ],
      [
        'doctor',
        'Harish Bhat',
        'ward',
        {
          chiefComplaint: 'Ward round, day 3',
          examination: 'Settling. Readings on the nursing chart reviewed.',
          assessment: 'Improving',
          plan: 'Continue supportive care. Plan step-down to the general ward if stable tomorrow.',
        },
        null,
        true,
      ],
      [
        'doctor2',
        'Zoya Ansari',
        'queue',
        {
          chiefComplaint: 'Sneezing and itchy eyes for a week',
          history: 'Worse in the mornings. No fever.',
          examination: 'Mild redness of the eyes. Throat normal.',
          assessment: 'Allergic rhinitis',
          icd10Code: 'J30.4',
          plan: 'Antihistamine at night; avoid dust where possible.',
          followUpDate: addDays(today, 14),
        },
        {
          items: [rx('Cetirizine 10 mg', '1 tablet', 'once at night', '7 days', 7)],
        },
        true,
      ],
      [
        'doctor2',
        'Aarav Patel',
        'queue',
        {
          chiefComplaint: 'Loose stools since yesterday',
          history: 'Taking fluids. No blood in stools.',
          plan: 'Oral rehydration; review tomorrow.',
        },
        {
          items: [
            rx('ORS sachet', '1 sachet in 1 litre water', 'sip through the day', '2 days', 4),
          ],
        },
        false,
      ],
      [
        'doctor2',
        'Gopal Krishnan',
        'ward',
        {
          chiefComplaint: 'Ward round, day 2',
          examination: 'Breathing easier when propped up.',
          assessment: 'Improving on supportive care',
          plan: 'Continue current care; walk with assistance.',
        },
        { items: [rx('Metformin 500 mg', '1 tablet', 'twice daily with meals', '5 days', 10)] },
        true,
      ],
    ];
    const signed = {};
    for (const [login, patient, where, sections, prescription, sign] of visits) {
      const work = await as(login, () => call('GET', '/clinical/worklist'));
      const source =
        where === 'ward'
          ? work.inpatients.find((a) => a.patient.fullName === patient) && {
              admissionId: work.inpatients.find((a) => a.patient.fullName === patient).admissionId,
            }
          : work.queue.find((q) => q.patient.fullName === patient && q.status !== 'cancelled') && {
              queueEntryId: work.queue.find((q) => q.patient.fullName === patient).queueEntryId,
            };
      if (!source) continue;
      const note = await as(login, () => call('POST', '/clinical/consultations', source));
      await as(login, () =>
        call('PUT', `/clinical/notes/${note.id}`, {
          ...sections,
          ...(prescription ? { prescription } : {}),
        }),
      );
      if (sign)
        signed[`${patient}:${where}`] = await as(login, () =>
          call('POST', `/clinical/notes/${note.id}/sign`, {}),
        );
    }
    // A correction to a signed note is an addendum.
    const round = signed['Harish Bhat:ward'];
    if (round) {
      await as('doctor', () =>
        call(
          'POST',
          `/clinical/notes/${round.id}/addenda`,
          {
            text: 'Addendum: the nursing chart for last night was reviewed after signing; no change to the plan.',
          },
          { 'Idempotency-Key': `seed-addendum-${round.id.slice(0, 8)}` },
        ),
      );
    }
    // The pharmacy fills Harish's paracetamol from the signed prescription; the rest stays pending.
    const visit = signed['Harish Bhat:queue'];
    const line = visit?.prescription?.items.find((i) => i.inventoryItem);
    if (line) {
      await as('pharmacy', () =>
        call(
          'POST',
          '/pharmacy/dispenses',
          {
            patientId: visit.patient.id,
            itemId: line.inventoryItem.id,
            quantity: line.quantity ?? 1,
            prescriptionItemId: line.id,
          },
          { 'Idempotency-Key': `seed-rx-${line.id.slice(0, 8)}` },
        ),
      );
    }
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
