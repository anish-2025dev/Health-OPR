# HealthOS client demo (`demo_for_oracle`)

A complete, working copy of HealthOS loaded with **fictional** people, for showing clients how every
role handles every scenario. **The demo shown to clients runs from branch `demo_for_oracle`** (owner,
2026-12-07) on one Oracle Cloud VM with **its own PostgreSQL database**, and all new demo work goes
into that branch. Branch `demo2` (Render's free plan, its own Neon database) runs the same demo as
it was on 2026-12-07 and is a **frozen reference**, not updated unless the owner asks. Neither demo
branch is ever merged into `main`.

- **No API keys needed.** No SMS or WhatsApp account is connected: every sign-in code (OTP) is
  **shown on the screen**, for any mobile number. Messages are only written to the server log.
- **Fresh every morning.** At 03:00 IST the demo wipes itself and reloads the data below with
  today's dates, so "today's queue" is always today. Anything a client changes is gone next day.
- **One address.** The API serves everything from one address (on Oracle: `https://<DEMO_DOMAIN>`;
  on the Render reference: service `healthos-demo2-api`):

| Website                   | Path                            |
| ------------------------- | ------------------------------- |
| Staff & employee app      | `/` (staff sign-in at `/login`) |
| Employee sign-in (mobile) | `/employee-login`               |
| Platform console (Suntek) | `/platform`                     |
| Patient website           | `/patient/`                     |

The Oracle VM never sleeps. Setting it up from zero, regression checklist and switch-over:
[docs/deployment/demo-for-oracle.md](docs/deployment/demo-for-oracle.md). The Render reference
(frozen) sleeps after about 15 idle minutes on the free plan; its guide is
[docs/deployment/demo2-setup.md](docs/deployment/demo2-setup.md).

## How to sign in

| Who                              | Where             | How                                                                   |
| -------------------------------- | ----------------- | --------------------------------------------------------------------- |
| Staff (every role below)         | `/login`          | Email + the demo password. The **Quick sign-in** box fills the email. |
| Employees                        | `/employee-login` | Company code `sunrise`, mobile number, then the code shown on screen  |
| Patients                         | `/patient/`       | Mobile number, then the code shown on screen; hospital code `sunrise` |
| Platform team (separate sign-in) | `/platform`       | Email + the demo password                                             |

**Hospital code:** `sunrise` (Sunrise Hospital). Every staff email ends in `@sunrise.test`.

**Demo password:** the `DEMO_PASSWORD` set on the server (`deploy/oracle/demo/.env` on the Oracle VM,
the service's settings on Render; never stored in this repository). It opens only this demo.

## How the app is organised (new on 24 Nov)

- **Each role lands on its own page:** the owner on the **Owner dashboard**, HR, managers and
  team leaders on **Waiting for me**, reception and the clinic manager on **Clinic today**,
  doctors and nurses on **My queue**, payroll on **Payroll**, employees on **My attendance**.
- **The menu is grouped** (Overview, Clinic, My work, Staff, Money, Settings); click a group to
  open it. Each role sees only its own pages. On a phone, tap **Menu** at the top left.
- **Waiting for me** lists everything this person can decide (leave, corrections, shift and
  profile changes, task reviews, loans, payouts, payroll), with counts on the menu.
- **Check in / Check out** is at the top of every page for anyone who is also an employee. Tap it:
  the phone's location is checked, then a code is shown **in the window** (demo only; the real
  product sends it by SMS). Tap **Use this code**, then **Confirm**. Checking out within a minute
  of checking in is refused (repeat-tap rule).
- Inner pages have **← Back** and a breadcrumb.
- **Products:** a hospital sees only the products it uses. In the platform console set a product
  to **Not purchased** or **Not used / cancelled** and it disappears completely for that hospital;
  **Suspended** keeps it visible but view only.

Two logins of the **same role** on two browsers show the same data; roles differ:
the admin has **no** owner dashboard, payroll approval or agreements; the clinic manager has **no**
employee, attendance or leave pages.

## Every role has 2 or more logins

| Role                      | Logins                                                                                | Their job in the demo                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Platform team (Suntek)    | `platform@sunrise.test`, `platform2@sunrise.test`                                     | Onboard hospitals, suspend/reactivate, products and trials, audit log                           |
| Owner                     | `owner@sunrise.test`, `owner2@sunrise.test`                                           | Owner dashboard (clinic, staff, money), approve payroll and big loans, agreements               |
| Admin                     | `admin@sunrise.test`, `admin2@sunrise.test`                                           | Runs everything (users, branches, setup, all modules) except the owner-only powers              |
| Clinic manager            | `clinic@sunrise.test`, `clinic2@sunrise.test`                                         | Clinic only: doctors, schedules, doctor leave, patients, privacy, clinic analytics              |
| Receptionist              | `reception@sunrise.test`, `reception2@sunrise.test`                                   | Register patients, book, walk-ins, check in, call next, waiting-room view                       |
| Doctor                    | `doctor@` Dr. Kavya, `doctor2@` Dr. Arjun, `doctor3@` Dr. Meera, `doctor4@` Dr. Rahul | **My queue**: call, start, complete, no-show; **Consultations**: notes, prescriptions, sign     |
| Nurse                     | `nurse@` Nisha, `nurse2@` Pooja                                                       | Queue, patient lookup, nursing station (record vitals and notes), own leave/attendance/advances |
| HR manager                | `hr@sunrise.test`, `hr2@sunrise.test`                                                 | Employees, leave, attendance, **approve loans & advances**, tasks, requests                     |
| Payroll manager           | `payroll@sunrise.test`, `payroll2@sunrise.test`                                       | Salaries, last month's payslips, this month's run (waiting for approval)                        |
| Department manager        | `manager@` Meena (front office, pharmacy), `manager2@` Vikram (nursing, laboratory)   | Approve their team's leave, corrections, shift changes; message the team                        |
| Team leader               | `teamlead@` Suresh (lab: Rekha), `teamlead2@` Farhan (pharmacy: Anita)                | Only their own team member's requests                                                           |
| Finance                   | `finance@sunrise.test`, `finance2@sunrise.test`                                       | **Payouts**: pay approved advances and loans                                                    |
| Pharmacist                | `pharmacy@` Deepa, `pharmacy2@` Rahim                                                 | **Pharmacy**: stock, receive batches, dispense to patients (billed), alerts                     |
| Lab technician            | `lab@` Joseph, `lab2@` Lakshmi                                                        | **Lab & radiology**: collect samples, enter and release results (no ordering)                   |
| Employee (mobile sign-in) | 8 people, see below                                                                   | "My …" pages: leave, attendance, advances & loans, tasks, payslips                              |
| Patient (mobile sign-in)  | 28 numbers, 34 people, see below                                                      | Book for self and family, track the live queue                                                  |

All emails end in `@sunrise.test`.

**Full names in the data.** Doctors: Dr. Kavya Iyer, Dr. Arjun Menon, Dr. Meera Pillai, Dr. Rahul
Verma. Staff: Meena Kulkarni, Vikram Reddy, Nisha Thomas, Pooja Shetty, Ravi Kumar, Sara George,
Divya Nair, Imran Sheikh, Leela Joshi, Kiran Patil, Farhan Qureshi, Anita Fernandes, Suresh Naidu,
Rekha Hegde. Logins without an employee record carry their role as the name (Hospital Owner,
Hospital Admin, Clinic Manager, Receptionist, HR Manager, Payroll Manager, Finance Officer, Platform
Admin, each with a "Two"). Pharmacists: Deepa Varghese, Rahim Siddiqui. Lab technicians: Joseph Mathew, Lakshmi Das. Patients: Asha, Kabir and Lata Rao; Rohit and Priya Sharma; Fatima Khan;
Gopal Krishnan; Neha Gupta; Arun Mishra; Zoya Ansari; Manoj, Sunita and Aarav Patel; Harish Bhat;
Meenal Desai; Tanvi Chopra (and Aasha Rao, the possible duplicate). Hospital history patients (one
mobile each, `9000000213`–`9000000229`): Vasanth Kumar, Shalini Menon, Prakash Hegde, Kamala Devi,
Naveen Reddy, Pallavi Kapoor, Mohan Saxena, Revathi Subramanian, Dinesh Yadav, Geeta Pandey, Sanjay
Malhotra, Irfan Qadri, Nandini Shenoy, Bhaskar Gowda, Anil Thakur, Sneha Bhosale, Farida Begum.

## Employees: 16 people, each with leave history, an advance and a loan

Every employee has **at least 3 leave requests** (one taken and approved, one waiting, one rejected;
some also cancelled one themselves) and **one salary advance and one loan** in different stages.
Managers, doctors and nurses sign in with their email; the others with their mobile.

| Sign in                  | Name      | Team (decides their leave)   | Leave                                     | Advance / loan                                                  |
| ------------------------ | --------- | ---------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| `9000000102`             | Ravi      | Nursing (Vikram)             | approved ×2, pending, rejected, cancelled | 2 advances **paid** (instalments recovered); loan **pending**   |
| `9000000103`             | Sara      | Nursing (Vikram)             | approved, pending ×2, rejected            | advance **rejected**; loan approved, **awaiting payout**        |
| `9000000108`             | Divya     | Nursing (Vikram)             | approved ×2, pending, rejected            | advance **pending**, advance **awaiting payout**; loan **paid** |
| `9000000104`             | Imran     | Front office (Meena)         | approved, pending, rejected ×2, cancelled | advance **awaiting payout**; loan **paid**, loan **rejected**   |
| `9000000106`             | Leela     | Front office (Meena)         | approved, pending ×2, rejected            | advance **paid**; 2 loans **pending**                           |
| `9000000107`             | Kiran     | Front office (Meena)         | approved, pending, rejected, cancelled    | advance **rejected**; loan **awaiting payout**                  |
| `9000000114`             | Anita     | Pharmacy (Farhan), on notice | approved, pending ×2, rejected            | advance **awaiting payout**; loan **rejected**                  |
| `9000000116`             | Rekha     | Laboratory (Suresh)          | approved, pending ×2, rejected, cancelled | advance **rejected**; loan **awaiting payout**                  |
| `teamlead2@sunrise.test` | Farhan    | Pharmacy (Meena)             | approved, pending ×2, rejected, cancelled | advance **pending**; loan **paid**                              |
| `teamlead@sunrise.test`  | Suresh    | Laboratory (Vikram)          | approved, pending ×2, rejected            | advance **paid**; loan **pending**                              |
| `manager@sunrise.test`   | Meena     | Front office (HR)            | approved, pending, rejected, cancelled    | advance **pending**; loan **paid**                              |
| `manager2@sunrise.test`  | Vikram    | Nursing (HR)                 | approved, pending, rejected               | advance **awaiting payout**; loan **rejected**                  |
| `doctor@sunrise.test`    | Dr. Kavya | Clinical (HR)                | approved, pending, rejected               | advance **paid**; loan **pending**                              |
| `doctor2@sunrise.test`   | Dr. Arjun | Clinical (HR)                | approved, pending, rejected, cancelled    | advance **rejected**; loan **awaiting payout**                  |
| `nurse@sunrise.test`     | Nisha     | Nursing (Vikram)             | approved, pending, rejected               | advance **pending**; loan **paid**                              |
| `nurse2@sunrise.test`    | Pooja     | Nursing (Vikram)             | approved, pending, rejected               | advance **awaiting payout**; loan **rejected**                  |

Also for most of them: attendance (last month + 2 weeks, with late, half day, absent and overtime),
attendance corrections, insurance claims, tasks, payslips, shift-change and profile-change requests.

**Check in** (top of every page, or **My attendance**) checks the phone's location against the branch (central Bengaluru, 100 m). To try
it anywhere: as the owner, open **Branches** and set the location to where you are (or widen the
radius).

## Patients: 34 people on 28 mobile numbers

| Mobile                    | People                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `9000000201`              | Asha, her son Kabir, her mother Lata (Lata is "awaiting the hospital's check")            |
| `9000000202`              | Rohit and his wife Priya                                                                  |
| `9000000208`              | Manoj, wife Sunita, son Aarav (all message consents given)                                |
| `9000000203`              | Fatima                                                                                    |
| `9000000204`              | Gopal (asked for a copy of his records)                                                   |
| `9000000205`              | Neha (asked for a correction)                                                             |
| `9000000206`              | Arun                                                                                      |
| `9000000207`              | Zoya, age 3 (SMS only)                                                                    |
| `9000000210`              | Harish, 80+ (no messages; priority walk-in)                                               |
| `9000000211`              | Meenal (SMS only)                                                                         |
| `9000000212`              | Tanvi                                                                                     |
| `9000000213`–`9000000229` | One person each, in the hospital history (admissions, visits, bills); see the names above |

Clients can also register **their own** mobile as a new patient or employee: the code appears on
screen for any number.

## Hospital (HMS) pages and who opens them

| Page                                       | Path                                        | Opens it                                                                                 |
| ------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Hospital intelligence                      | `/intelligence`                             | owner, admin, clinic manager                                                             |
| Clinic today                               | `/clinic`                                   | owner, admin, clinic manager, receptionist                                               |
| Consultations (doctor's worklist)          | `/consultations`                            | doctors only (`doctor@`–`doctor4@`)                                                      |
| A consultation note                        | `/consultations/notes/:id`                  | doctors, nurses, clinic manager, admin, owner (drafts: their author only)                |
| Patient history                            | `/patients/:id/timeline`                    | everyone with patient access; each section by permission (notes: clinical staff only)    |
| Admissions & beds                          | `/admissions`                               | owner, admin, clinic manager, receptionist, doctor, nurse (nurse reads only)             |
| Billing & payments, a bill, printable bill | `/billing`, `/billing/bills/:id`, `…/print` | owner, admin, clinic manager, receptionist; doctor reads only                            |
| Tax rules                                  | `/billing/tax-rules`                        | owner and admin change them; billing staff read them                                     |
| Pharmacy (stock, dispense, prescriptions)  | `/pharmacy`, `/pharmacy/items/:id`          | pharmacists (`pharmacy@`, `pharmacy2@`), clinic manager, admin, owner; doctor/nurse read |
| Lab & radiology (worklist, an order)       | `/lab`, `/lab/orders/:id`                   | lab technicians (`lab@`, `lab2@`), doctors, nurses, reception (status only), managers    |
| Nursing station, a patient's chart         | `/nursing`, `/nursing/admissions/:id`       | nurses (`nurse@`, `nurse2@`) record; doctors read; clinic manager, admin, owner          |

On the live site every path is under the demo's address: `https://<DEMO_DOMAIN>` on the Oracle VM
(the client demo), or `https://healthos-demo2-api-6m1j.onrender.com` on the frozen Render reference
(for example `/login`, `/employee-login`, `/patient/`, `/platform`). The sign-in sheet
`exports/sunrise-logins.xlsx` lists every login, page and API endpoint with its full address.

## Six weeks of hospital history (what to look at)

The demo hospital has about **six weeks** of fictional hospital work, made through the real API and
back-dated, so lists, charts and the intelligence page look like a running hospital:

| Module             | Records (fresh seed)                                                                                 | Look at                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Wards and beds     | 4 wards, 24 beds; 10 in a bed now, 1 under maintenance                                               | `/admissions`: bed board ~43 % occupied                                          |
| Admissions         | ~38 rows: 10 in hospital, 24 discharged (2 today), 4 transfers (ICU → ward); one encounter each      | Admissions list **Discharged**; Prakash, Sanjay, Bhaskar and Mohan moved beds    |
| Bills and payments | ~70 bills (draft, finalized and unpaid, part paid, paid, cancelled), ~50 payments by cash, card, UPI | `/billing` filters; payments today and this month on `/intelligence`             |
| Pharmacy           | 42 medicines, 61 batches (6 low stock, 5 batches expiring within 60 days, 1 expired), ~85 dispenses  | `/pharmacy` alerts; a medicine's ledger: receipts months ago, dispenses since    |
| Lab and radiology  | ~105 orders in every status, ~20 radiology reports, ~20 % abnormal, median turnaround about 5 hours  | `/lab` (all orders), **Released**; turnaround on `/intelligence`                 |
| Nursing            | ~330 readings: every 4 h (ICU) or 6 h for everyone in a bed, some for past stays; 2 corrections      | `/nursing` → any chart (Mohan, Farida: corrected pulse; Vasanth: BP above range) |
| Consultations      | ~75 notes by all four doctors (~70 signed, 5 drafts), ~50 prescriptions (most dispensed), 4 addenda  | `/consultations` as each doctor; a patient's history page                        |

## Scenarios, and who handles each

### 1. Out-patient queue (patient → reception → doctor)

**Data:** 4 doctors (general physician, paediatrics, gynaecology, orthopaedics), each with a live
queue today: waiting, checked in, called, in consultation, completed, no-show, and one **priority**
elderly patient (Harish). Bookings for the next 3 working days, two **cancelled** with a reason.
About 2 weeks of past visits for analytics. Dr. Arjun and Dr. Meera each have a **day of leave**
coming up (their slots disappear).

1. **Patient** (`/patient/`, `9000000201`): book Kabir with a doctor → **Track live queue**.
2. **Receptionist** (`reception@`): **Reception & queue** → find the booking, **check in**; add a
   walk-in; **Call next**. Open the waiting-room display in another tab.
3. **Doctor** (`doctor@`): **My queue** → start → complete. The patient's tracking page updates.
4. **Clinic manager** (`clinic@`): doctor schedules and leave; **Analytics**.

### 2. Leave (employee → team leader / manager → HR)

**Data:** 64 requests: 22 pending, 18 approved, 17 rejected, 7 cancelled. Every manager, team leader
and HR has requests **waiting**. Rekha's sick leave waits for **her answer** to Suresh's question.
Balances, an opening balance and an HR correction; team calendar.

1. **Employee** (`9000000103` Sara): **My leave** → see approved/pending/rejected, balance; apply.
2. **Team leader** (`teamlead@` Suresh): sees **only Rekha**; asks for information or approves.
3. **Department manager** (`manager2@` Vikram): **Leave** → approve or reject the nursing team's
   pending requests (with a comment the employee sees).
4. **HR** (`hr@`): every request, balances, adjustments, leave types and who approves each type.

### 3. Salary advances and loans (employee → HR → Finance → payroll recovery)

**Data:** for all 16 employees: 18 salary advances and 18 loans (+ insurance and other claims). Pending
(HR to decide), approved and **awaiting payout** (Finance), **paid** with instalments recovered, and
**rejected** with a reason. Owner-set HR approval limits: advances ₹30,000, loans ₹1,00,000.

1. **Employee** (`9000000106` Leela): **My claims & advances** → request a loan or advance.
2. **HR** (`hr@`): **Claims** → filter loans/advances → approve (amount, months, instalment) or
   reject. Above the limit, HR cannot approve.
3. **Finance** (`finance@`): **Payouts** → record the payment (the approver cannot also pay it).
4. **Owner** (`owner@`): change the loan/advance settings and HR limits.

### 4. Attendance and corrections

**Data:** last month in full and the last 2 weeks; corrections pending, approved and rejected.
Employee checks in on the phone (location-checked); manager (`manager@`) approves corrections; HR
sees everyone.

### 5. Shifts, profile changes and tasks

**Data:** shifts General 9–6, Evening 14–22, Night 22–06. Shift requests: temporary (approved),
permanent (rejected), swap (pending). Profile changes pending/approved/rejected. Tasks in every state:
pending, in progress, on hold, **waiting for review**, completed, returned for rework, cancelled,
overdue, with comments. HR (`hr@`) reviews; managers decide shift requests for their team.
Every employee login opens **My profile & shifts** (`/my-requests`): their own details, with
**Request change** pre-filled (only changed fields go to HR); work details are read-only.

### 6. Payroll

**Data:** salary structures for all 16. **Last month approved** with payslip PDFs; **this month
calculated and waiting for approval**, with an allowance, a bonus and a deduction.
Payroll manager (`payroll@`) prepares; owner (`owner@`) approves; employees download payslips.
Statutory rates (PF, ESI, TDS) are not seeded: they must come from an approved source.

### 7. Messages

To everyone, to a team, to one person, and payslip-ready notices. HR or a manager sends; employees
read them under **Messages**.

### 8. Patient privacy (DPDP)

**Data:** access (open), nomination (open), correction (in progress), grievance (completed); a
possible duplicate patient (**Aasha Rao**) in **Patient privacy → Duplicate review**. Handled by the
clinic manager (`clinic@`).

### 9. Platform console (Suntek team)

**Data:** 5 hospitals: Sunrise Hospital (`sunrise`, active), Green Valley (both products),
Lakeside (**suspended**, payment overdue), Hilltop (owner **not signed in yet**, fresh invite link),
Riverside (**trial**). Onboard a new hospital and copy its one-time owner link (shown on screen).

### 10. Admissions & beds (reception / doctor → nurse)

**Data:** 4 wards at the main branch: **General Ward** (B01–B06, B13–B16), **ICU** (B07–B09,
B17–B18), **Private Room** (B10–B12, B19–B20) and **Maternity Ward** (M01–M04); **B06 under
maintenance**. 10 patients in hospital now: Harish (ICU B07), Vasanth (ICU, admitted today), Gopal,
Rohit, Mohan (moved from the ICU), Kamala and Farida (General Ward), Sunita and Anil (Private Room),
Sneha (Maternity Ward). Bed numbers of the history patients may differ by day. 24 discharged stays
over six weeks (two of them today), including 3 ICU → ward transfers. Menu **Clinic →
Admissions & beds** (`/admissions`).

1. **Receptionist** (`reception@`): click a **Free** bed → search a patient → **Admit**. Click an
   occupied bed → **Move to another bed** or **Discharge patient**. Reception never sees admission
   notes or discharge summaries.
2. **Doctor** (`doctor@`): the same, plus admission notes and a discharge summary.
3. **Nurse** (`nurse@`): reads the bed board and admissions (with notes); no admit or discharge.
4. **Clinic manager** (`clinic@`): everything above plus **Ward and bed setup** (add a ward, add
   beds) and **Put under maintenance / Mark as free** on a free bed.

### 11. Billing & payments (reception → clinic manager → owner)

**Data:** GST rules for every charge type, approved by the owner with the owner's **sample rates**
(consultation, diagnostics, bed and procedure 0 %, pharmacy 12 %, other 18 %; source "Demo sample
(owner 2026-12-06); verify with a tax adviser"). About 70 bills over six weeks: a bill for every
discharged stay (bed days, doctor visits, procedures such as deliveries and surgeries, medicines and
tests), outpatient consultation bills, drafts for everyone in hospital; paid, part paid, finalized
and unpaid, and cancelled; about 50 payments by cash, card and UPI (some today). Among them, 9 for
the scenario below: **drafts** for the patients in hospital
(Harish ICU, Gopal, Sunita) with bed, procedure, medicine and test charges; **paid** (Arun after
discharge, Asha OPD, Tanvi with a follow-up discount line), **part paid** (Meenal), **unpaid** (Fatima)
and one **cancelled** (Neha). Menu **Clinic → Billing & payments** (`/billing`).

1. **Receptionist** (`reception@`): open Harish's draft → **Add a charge** (pick _Pharmacy_: GST 12 %
   is added from the rule) → **Finalize bill** → **Record a payment** (cash, card or UPI; more than
   the balance is refused). **Printable view** → _Print / save as PDF_. **New bill** for an OPD
   patient; a second bill for the same patient while one is open points to the open one.
2. **Clinic manager** (`clinic@`): the same; reads **Tax rules** but cannot change them.
3. **Doctor** (`doctor@`): reads bills only. **Nurse** (`nurse@`): no billing menu.
4. **Owner** (`owner@`): **Tax rules** → add a draft rule with its source, **Approve**, or **End
   rule** on a date. Bills already made keep the rate they were billed at.

### 12. Pharmacy (pharmacist → billing)

**Data:** 42 medicines at the main branch with 61 batches (received 2–4 months ago) and expiry
dates. **Low stock** (below their reorder level): Insulin glargine, Insulin regular, Enoxaparin,
Salbutamol inhaler, ORS; **out of stock**: Diclofenac gel (a damaged batch adjusted to zero).
**Expiring within 60 days**: Amoxicillin, Atorvastatin, Ibuprofen, Doxycycline and Ceftriaxone
batches. **Expired on the shelf**: one Cough syrup batch (never dispensed); an expired Povidone iodine
batch was written off. About 85 dispenses over six weeks, most against a signed prescription, plus
12 today (Harish, Gopal, Sunita, Asha, Fatima, Rohit, Tanvi, Manoj, Neha), each billed as a pharmacy line with 12 % GST on the patient's open bill. Menu
**Clinic → Pharmacy** (`/pharmacy`); a pharmacist lands there after sign-in.

1. **Pharmacist** (`pharmacy@`): **Stock** (badges in words: _Low stock_, _Out of stock_, _Expires
   soon_) → open a medicine: batches first-to-expire first, the stock ledger, **Adjust** (with a
   reason; never below zero), **Write off** an expired batch. **Dispense**: find a patient, pick a
   medicine and quantity → the message names the bill it was added to. Asking for more than is in
   date is refused. **Receive stock**: new batch with expiry. **Alerts**: low, expiring, expired.
2. **Receptionist** (`reception@`): open that bill under **Billing & payments**: the medicine line
   with 12 % GST is there. No pharmacy menu.
3. **Doctor / nurse**: read stock and alerts only. **Clinic manager**: everything a pharmacist does.

### 13. Lab and radiology (doctor or reception → lab technician)

**Data:** 15 lab tests (complete blood count, sugar, HbA1c, lipid profile, liver and kidney
function, urine routine, thyroid, ESR, CRP, dengue NS1, Widal, vitamin D, malaria) with result
fields and **sample reference ranges** (plausible, for training only), and 5 radiology studies
(X-ray chest and knee, ultrasound abdomen, CT head, MRI lumbar spine). About 90 orders over six
weeks for the admissions and outpatient visits, released a few hours after ordering (median about 5
hours), around one in five with an abnormal value or report. Today, 17 orders in every status:
_Ordered_ (Tanvi, Sunita, Priya: CBC and CRP), _Sample collected_ (Rohit), _In progress_ (Fatima,
Arun's CT), _Result entered_ (Harish's kidney tests, Manoj's liver tests, Zoya's ultrasound),
_Released_ (Harish's CBC, Gopal's lipid profile and HbA1c, Asha's CBC, Neha's dengue NS1, Kabir's
chest X-ray) and one _Cancelled_ (Tanvi's ESR; its charge left her draft bill). Harish's orders
belong to his admission. Abnormal values: Harish (low haemoglobin, high WBC, high urea and
creatinine), Gopal (high cholesterol and HbA1c, low HDL), Manoj (high bilirubin and enzymes),
Neha (NS1 positive). Every test ordered is a `diagnostic` line (0 % GST) on the patient's open bill.
Menu **Clinic → Lab & radiology** (`/lab`); a lab technician lands there after sign-in.

1. **Doctor** (`doctor@`) or **receptionist** (`reception@`): **New order** → find a patient, tick
   tests, priority → the message names the bill they were added to. Cancel an order before its
   sample is collected (the charge leaves a draft bill; on a finalized bill it stays and the page
   says so).
2. **Lab technician** (`lab@`): **Worklist** (urgent first; status and priority in words) → open an
   order → **Collect sample** → **Start** → enter values (the flag shows as _Low_ / _High_ /
   _Normal_ while typing) or a radiology report (findings and impression) → **Release result**. A
   released result cannot be changed.
3. **Receptionist**: sees each order's status but never the values ("Result values are shown to
   clinical and lab staff only"). **Doctor / nurse**: read results. **Clinic manager**: everything,
   including the **Test catalogue** (add tests, result fields and ranges, prices).

### 14. Nursing station (nurse → doctor, clinic manager)

**Data:** fictional readings for everyone in a bed now (every 4 hours in the ICU, every 6 hours on
the wards, for their whole stay) and up to ten readings for each past stay; fever, fast pulse, low
SpO2, high blood pressure or high sugar where the case has it, settling over the stay. Farida has a
pulse typed as 192 and corrected to 92. Today's scenario, every 2–4 hours: Harish (ICU, about
3 days: fever, fast pulse, low SpO2 and high blood sugar at first, settling; intake/output), Gopal
(SpO2 below range on the first day; one pulse typed as 188 and corrected to 88 with a reason),
Sunita (blood pressure above range) and Rohit (admitted today, all in range). Nisha and Pooja take
turns. The **alert ranges are sample ranges for training** ("Sample ranges for training; set by
your clinical team"): the software has no built-in thresholds and calculates no score. Menu
**Clinic → Nursing station** (`/nursing`); nurses still land on **My queue**.

1. **Nurse** (`nurse@` or `nurse2@`): **Ward patients** (filter by ward) shows each patient's latest
   readings; readings outside the ranges say _High_ / _Low_ in colour and word, with "n outside
   range". **Record vitals** → enter readings and a note (time taken may be earlier in the stay).
2. **Open chart**: a small trend for pulse, temperature, SpO2 and BP, and every reading. **Correct**
   a reading: enter the full corrected readings and a reason; the original stays, marked
   _Corrected_ (readings are never edited or deleted). A discharged patient's chart is read-only.
3. **Doctor** (`doctor@`): reads the station and charts, does not record. **Clinic manager**
   (`clinic@`): everything, plus **Alert ranges** (change the low/high values and their note).
   **Receptionist**, pharmacist and lab technician: no nursing station.

### 15. Consultations (doctor → pharmacist, nurse)

**Data:** about six weeks of fictional, generic notes by all four doctors: an admission note with a
prescription and a later ward round for each stay (Dr. Meera: deliveries, caesarean, hysterectomy;
Dr. Rahul: fractures, knee and back), outpatient notes for about 25 visits of the last two weeks
(some still drafts, two with an addendum after the report), about 50 prescriptions, most filled by
the pharmacy. Today's scenario by Dr. Kavya (`doctor@`) and Dr. Arjun (`doctor2@`): signed notes for today's visits of Harish (fever; paracetamol and pantoprazole
prescribed) and Zoya (allergic sneezing; cetirizine), ward-round notes for Harish (with an addendum)
and Gopal, and drafts for Meenal and Aarav (only their author sees them). The pharmacy has dispensed
Harish's paracetamol against the prescription; the other lines wait. No diagnosis suggestions and no
dose or interaction checks: everything clinical is typed by the doctor.

1. **Doctor** (`doctor@`): menu **Clinic → Consultations** (`/consultations`): today's queue and
   admitted patients with **Start consultation** / **Continue consultation**. Write the sections, an
   optional ICD-10 code and follow-up date, add medicines (optionally linked to a pharmacy item),
   **Save draft**, then **Sign note** (it can no longer change; add an **addendum** instead). **Order
   lab tests** opens the lab order form for the patient and visit.
2. **Pharmacist** (`pharmacy@`): **Pharmacy → Prescriptions**: signed prescriptions waiting to be
   dispensed (medicines only, never the note). **Dispense** → choose the stock item and quantity →
   **Confirm dispense** (billed as usual).
3. **Patient history** (`/patients/:id/timeline`, button on the patient page): doctors see visits,
   notes, prescriptions, tests and admissions; nurses and the clinic manager read the signed notes;
   the receptionist sees visits and admissions only; the pharmacist only prescriptions.
4. `doctor2@` reads Dr. Kavya's signed notes but cannot edit or sign them. The owner and clinic
   manager read notes but never write them. Reception and the lab: no consultation notes.

### 16. Hospital intelligence (owner, admin, clinic manager)

**Data:** nothing extra: the figures are counted from the six weeks of wards, admissions, bills,
pharmacy stock, lab orders, nursing readings and consultation notes above (fictional), so every
card has a value: ~43 % occupancy, ~27 admissions and ~18 discharges in the default period, an
average stay, a median lab turnaround of a few hours, billed and collected amounts by category.

1. **Owner** (`owner@`) or **clinic manager** (`clinic@`): menu **Overview → Hospital
   intelligence** (`/intelligence`): occupied beds and occupancy, pending lab orders, money
   collected this month, outstanding bills, low stock items and out-of-range vital readings (counts
   only), then beds and admissions, lab orders by status with the median order-to-release time,
   billed and collected (today, this month, the chosen period) with a breakdown by category,
   pharmacy, nursing station and consultation counts. Filter by branch and dates.
2. The same headline cards are on the **Owner dashboard** and on **Clinic today** (`/clinic`) for
   the clinic manager, with a **Details** link.
3. Reception, nurses, doctors, the pharmacy, the lab and HR do not get this page (the API refuses).

### 17. Analytics dashboards for every role (with motion)

**Data:** nothing extra beyond the history above (fictional); today's queue check-ins are spread
over the morning so the front desk's hour chart has shape. Numbers count up, lines draw, bars and
rings grow once on load and again when the range changes; with the theme's **Performance mode** or
the device's "reduce motion" setting everything shows its final value at once. Every chart has its
numbers in words for screen readers, and each section appears only with the matching permission.

1. **Owner** (`owner@`) → **Owner dashboard**: a greeting, KPI tiles (patients seen, collected,
   staff in today, waiting for you, last net pay), patients seen with **Today / 14 days / 6 months**,
   a staff-in-today ring, six months of payroll, collections, then **Waiting for you**: approve a
   leave request or an attendance correction inline (a tick and a message saying where to reverse
   it; there is no Undo because an approval cannot be taken back), or **Details** to read the
   reason and reject with a comment. Loans and payroll show **Review** (their own pages decide).
   The month sections are below as before.
2. Everyone else: menu **Overview → My analytics** (`/insights`), one tab per role held:
   - `clinic@` **Clinic**: patients seen, no-show rate, average wait, doctor utilisation, bed
     occupancy, collections, lab turnaround.
   - `doctor@` **My patients**: only Dr. Kavya's own numbers (today's queue ring, patients seen,
     consultation time, no-shows, signed notes vs drafts, her lab orders), plus **Me**.
   - `reception@` **Front desk**: today's arrivals by hour, booked vs walk-ins, payments by
     cash/card/UPI, no-shows.
   - `nurse@` **Ward**: inpatients, readings per shift, out-of-range readings (counts only),
     admissions and discharges, plus **Me**.
   - `pharmacy@` **Pharmacy**: dispenses, top 10 medicines, stock value by form, low stock, expiry.
   - `lab@` **Lab**: orders by status, turnaround, workload per test, urgent tests waiting.
   - `hr@` **People**: headcount, staff in today, six months of attendance rate and late arrivals,
     leave by type, requests waiting, headcount by department.
3. Employees (for example `9000000102`): **My attendance → My analytics**: days worked this month
   (ring), late days, leave balance, net pay of the last payslips.

## A 15-minute tour

1. Patient `9000000201` books Kabir and tracks the queue.
2. `reception@` checks in, adds a walk-in, calls next; `doctor@` completes the visit.
3. Employee `9000000102` checks in (see the location note) and opens **My leave**.
4. `teamlead@` answers Rekha's leave; `manager2@` approves Sara's leave.
5. `9000000106` requests an advance → `hr@` approves it → `finance@` records the payout.
6. `payroll@` opens last month's payslips; `owner@` approves this month's payroll.
7. `owner@`: **Owner dashboard** (charts and Waiting for you), **Hospital intelligence**, **Analytics**, **Audit log**; switch light/dark theme. Then `doctor@`, `pharmacy@` or `hr@` → **My analytics**.
8. Hospital: `reception@` **Admissions & beds** (bed board) and **Billing**; `nurse@` **Nursing
   station** → a chart; `doctor@` **Consultations**; `pharmacy@` **Pharmacy → Prescriptions**;
   `lab@` **Lab & radiology** worklist.
9. `platform@` at `/platform`: reactivate Lakeside, onboard a new hospital.

## What the demo cannot show

- **WhatsApp** (switched off; confirmations fall back to SMS, which is only logged).
- Real **SMS** delivery: codes are shown on screen instead.
- Uploaded claim files sit on the server's temporary disk and disappear on restart.
- Not built yet: recruitment, performance reviews.
- Changing a shared login: the Sunrise Hospital logins and `platform@`/`platform2@` cannot change
  their password, wrong passwords never lock them, their roles and status cannot be changed, and the
  console cannot suspend, re-plan or reconfigure Sunrise Hospital (message: create your own hospital
  in the platform console). A hospital you create in the console has none of these limits.

## Checks that keep the demo full

- The seed counts records per module and fails below the minimums in
  `apps/api/scripts/sample-seed-more.js` (for example 48 leave requests, 36 claims, 30 admissions,
  50 bills, 60 dispenses, 80 lab orders, 250 nursing readings, 50 consultation notes). The hospital
  history is in `apps/api/scripts/sample-seed-hms.js`; a fresh seed takes about 40 seconds locally.
- `npm run sample:check-pages --workspace apps/api -- --slug sunrise` signs in as every role and every
  employee and fails if a page would be empty (433 checks, including every role dashboard's main chart, 3+ leave requests and 2+
  advances/loans for every employee).
- CI job `demo-seed` seeds once for each day of the week.
- CI job `demo-oracle` builds and starts the Oracle demo stack and checks the websites, logins,
  headers and every demo page.
- CI job `demo-rehearsal` builds and starts the demo exactly as Render does (render.yaml's commands
  and settings), then checks the three websites, the owner and console sign-ins and every page.
