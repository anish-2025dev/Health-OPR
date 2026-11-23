# HealthOS client demo (demo2): logins and a guided tour

The **client demo** runs on Render's free plan from the **`demo2` branch** (never merged into `main`),
with its **own database** and only **fictional** people. It needs **no SMS or WhatsApp account**: every
sign-in code appears **on the screen**, and messages are only written to the server log. The whole demo
**resets every night at 03:00 IST** to fresh fictional data with recent dates, so anything a client
changes is gone the next day. Real hospitals' data is never involved.

Setting it up from zero: [docs/deployment/demo2-setup.md](docs/deployment/demo2-setup.md).

## Addresses

Live demo (Render added the suffix `-iqs4` because the plain names were taken by another account):

| Website              | Address                                          |
| -------------------- | ------------------------------------------------ |
| Staff & employee app | https://healthos-demo2-web-iqs4.onrender.com     |
| Patient website      | https://healthos-demo2-patient-iqs4.onrender.com |
| Platform console     | staff app address + `/platform`                  |

The free server **sleeps after about 15 minutes without visitors**. The first page after that can take
about a minute to load (longer right after 03:00 IST, while it reloads the demo data). Open it a few
minutes before showing someone.

## Password and hospital code

- **Password for every email login below:** the `DEMO_PASSWORD` you set in Render. Give it to the
  people you are presenting to; it opens only this demo.
- **Hospital code** (employees and patients type it, or it comes with the QR link): `demo2`
- The staff sign-in page has a **Demo logins** box: pick a role to fill in its email.

## Logins (at least 2 of every type)

### Platform console (the Suntek team): `<staff app>/platform`

This is a **separate sign-in** from the hospital one: platform emails do not work on `/login`, and
hospital emails do not work on `/platform`.

| Email                  | What to try                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `platform@demo2.test`  | 5 hospitals in different states; onboard a new one; one-time owner link; audit log |
| `platform2@demo2.test` | Same, as a second team member                                                      |

### Hospital staff: `<staff app>/login`

| Role               | Emails                                                                                                                                | What to try                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Owner / admin      | `owner@demo2.test`, `admin@demo2.test`                                                                                                | Everything: analytics, approve this month's payroll, users & roles, audit log   |
| Clinic manager     | `clinic@demo2.test`, `clinic2@demo2.test`                                                                                             | Clinic today, doctors and their leave, patient privacy requests, analytics      |
| Receptionist       | `reception@demo2.test`, `reception2@demo2.test`                                                                                       | Register a patient, book, add a walk-in, check in, call next, waiting-room view |
| Doctor             | `doctor@demo2.test` (Dr. Kavya), `doctor2@demo2.test` (Dr. Arjun), `doctor3@demo2.test` (Dr. Meera), `doctor4@demo2.test` (Dr. Rahul) | "My queue": call, start, done                                                   |
| Nurse              | `nurse@demo2.test` (Nisha), `nurse2@demo2.test` (Pooja)                                                                               | Queue and patient lookup, own attendance                                        |
| HR manager         | `hr@demo2.test`, `hr2@demo2.test`                                                                                                     | Employees, attendance corrections, leave, claims, profile requests, tasks       |
| Payroll manager    | `payroll@demo2.test`, `payroll2@demo2.test`                                                                                           | Salaries, last month's approved payroll and payslips, this month's run          |
| Department manager | `manager@demo2.test` (Meena: front office, pharmacy), `manager2@demo2.test` (Vikram: nursing, laboratory)                             | My team, approve leave, corrections and shift changes, message the team         |

### Employees: `<staff app>/employee-login`

Company code `demo2`, then the mobile number. The code appears on screen.

| Mobile     | Name   | Team                 | Waiting for them in the demo                                       |
| ---------- | ------ | -------------------- | ------------------------------------------------------------------ |
| 9000000102 | Ravi   | Nursing (Vikram)     | Approved leave and shift change, salary advance, task approved     |
| 9000000103 | Sara   | Nursing (Vikram)     | Pending leave, task returned for rework, approved profile change   |
| 9000000108 | Divya  | Nursing (Vikram)     | Approved leave, rejected claim, pending swap request, overdue task |
| 9000000104 | Imran  | Front office (Meena) | Rejected leave and shift change, task waiting for review           |
| 9000000106 | Leela  | Front office (Meena) | Pending sick leave, pending loan, pending attendance correction    |
| 9000000107 | Kiran  | Front office (Meena) | Rejected attendance correction, approved insurance claim           |
| 9000000113 | Farhan | Pharmacy (Meena)     | Task in progress with a comment, pharmacy message                  |
| 9000000114 | Anita  | Pharmacy (Meena)     | On notice period, pending insurance claim                          |
| 9000000115 | Suresh | Laboratory (Vikram)  | Pending leave, critical task in progress                           |
| 9000000116 | Rekha  | Laboratory (Vikram)  | Task on hold                                                       |

**Mark attendance** checks the phone's location against the branch (central Bengaluru, 100 m). To
try it from anywhere, sign in as the owner, open **Branches**, set the branch location to where you
are (or raise the radius), then check in as an employee.

### Patients: `<patient website>`

Sign in with the mobile number (the code appears on screen). When asked, the hospital code is
`demo2`.

| Mobile     | People on that number                                                          |
| ---------- | ------------------------------------------------------------------------------ |
| 9000000201 | Asha, her son Kabir, her mother Lata (Lata is "awaiting the hospital's check") |
| 9000000202 | Rohit and his wife Priya                                                       |
| 9000000208 | Manoj, his wife Sunita and their son Aarav (all message consents given)        |
| 9000000203 | Fatima                                                                         |
| 9000000204 | Gopal (asked for a copy of his records)                                        |
| 9000000205 | Neha (asked for a correction)                                                  |
| 9000000206 | Arun                                                                           |
| 9000000207 | Zoya, age 3 (SMS only, no WhatsApp)                                            |
| 9000000210 | Harish, 80+ (no messages; priority walk-in)                                    |
| 9000000211 | Meenal (SMS only)                                                              |
| 9000000212 | Tanvi                                                                          |

### Registering new people during the demo

Because the demo has no SMS account, the code appears on screen for **any** mobile number, so a client
can register themselves as a patient or be added as an employee with their own number and sign in
straight away. Everything is deleted at the nightly reset.

The platform console can onboard a new hospital too; the owner's one-time link is shown on screen.

## What's already in the demo

Every record is fictional and created through the real API (same checks as real use). Dates move
with the nightly reset, so "today" is always today. The seed prints a count per module and fails if
a module drops below the minimum in the table (`apps/api/scripts/demo-seed-more.js`).

| Area                          | What you will find (about)                                                                                                        | States shown                                                                                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Platform console**          | 5 hospitals: Sunrise Demo Hospital (`demo2`), Green Valley Clinic, Lakeside Nursing Home, Hilltop Eye Care, Riverside Diagnostics | Active, **suspended** (Lakeside), owner **not yet signed in** (Hilltop, fresh invite), **trial** product (Riverside), both products (Green Valley); platform audit log                            |
| **Doctors**                   | 4: general physician, paediatrics, gynaecology, orthopaedics                                                                      | Different weekly hours and slot lengths; 2 days of doctor leave ahead                                                                                                                             |
| **Patients**                  | 17 in 11 phone numbers, ages 3 to 80+                                                                                             | 3 families; one member awaiting the hospital's check; one possible duplicate (**Aasha Demo**) in **Patient privacy → Duplicate review**; WhatsApp + SMS, SMS only, no messages, marketing consent |
| **Today's queue** (Dr. Kavya) | Walk-ins and bookings                                                                                                             | Waiting, checked-in, called, in consultation, completed, no-show, one **priority** patient                                                                                                        |
| **Appointments**              | Today and the next 3 working days                                                                                                 | Booked, checked-in, **cancelled** (with reason)                                                                                                                                                   |
| **Past visits**               | About 2 weeks for all 4 doctors (≈450)                                                                                            | Completed and no-shows, for **Analytics**                                                                                                                                                         |
| **Privacy requests**          | 4                                                                                                                                 | Open (access, nomination), in progress (correction), completed (grievance)                                                                                                                        |
| **Employees**                 | 16 in 5 departments, 6 designations                                                                                               | Active and **on notice** (Anita); reporting managers Meena and Vikram                                                                                                                             |
| **Attendance**                | Last month in full and the last 2 weeks                                                                                           | Present, late, half day, absent, overtime; 4 corrections: pending, approved, rejected                                                                                                             |
| **Leave**                     | 6 requests, 2 types, balances                                                                                                     | Pending, approved, rejected; opening balance and an HR correction                                                                                                                                 |
| **Shifts**                    | General 9–6, Evening 14–22, Night 22–06                                                                                           | Change requests: temporary (approved), permanent (rejected), swap (pending)                                                                                                                       |
| **Tasks**                     | 9                                                                                                                                 | Pending, in progress, on hold, **waiting for review**, completed, returned, cancelled, overdue; comments                                                                                          |
| **Claims**                    | 5                                                                                                                                 | Salary advance (approved, 3 instalments), loan (pending), insurance (approved / pending), other (rejected)                                                                                        |
| **Profile changes**           | 3                                                                                                                                 | Pending, approved, rejected                                                                                                                                                                       |
| **Payroll**                   | Salary structures for all 16                                                                                                      | **Last month approved** with payslip PDFs; **this month calculated, waiting for approval**, with an allowance, a bonus and a deduction                                                            |
| **Messages**                  | 7                                                                                                                                 | To everyone, to a team, to one person; payslip-ready notices                                                                                                                                      |

Not in the demo because the product does not have them yet: recruitment, performance reviews.
Statutory rates (PF, ESI, TDS) are not seeded: they must come from an approved source, never invented.

## A 10-minute tour

1. **Patient** (on a phone): open the patient website, sign in with `9000000201`, book Kabir with a
   doctor, then tap **Track live queue**.
2. **Reception** (`reception@demo2.test`): open **Reception & queue**, find the booking, add a walk-in,
   mark an arrival, **Call next**. Open the waiting-room display in another tab.
3. **Doctor** (`doctor@demo2.test`): **My queue**: start and finish a consultation. The patient's
   tracking page updates.
4. **Employee** (on a phone): employee sign-in with `9000000102`; check in (see the location note
   above).
5. **Manager** (`manager2@demo2.test`): **Leave**: approve Sara's request. **Send messages** to the team.
6. **Payroll / owner**: **Payroll**: open last month's approved run and download a payslip PDF.
7. **Owner**: **Owner dashboard**, **Analytics** and the **Audit log**; switch the light/dark theme.
8. **Platform console** (`platform@demo2.test`, at `/platform`): see the suspended and trial
   hospitals, reactivate Lakeside, onboard a new hospital and copy the one-time owner link.
9. **HR** (`hr@demo2.test`): **Claims**, **Tasks** (one waits for review) and **Profile requests**.
10. **Owner**: **Payroll** → this month's run → **Approve**.

## What the demo cannot show

- **WhatsApp** booking and registration (they need a Meta business account); WhatsApp messages are only
  logged.
- Real **SMS** delivery (codes are shown on screen instead).
- Claim files are kept on the demo server's temporary disk and disappear on restart.
