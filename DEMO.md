# HealthOS client demo (demo2): logins and a guided tour

The **client demo** runs on Render's free plan from the **`demo2` branch** (never merged into `main`),
with its **own database** and only **fictional** people. It needs **no SMS or WhatsApp account**: every
sign-in code appears **on the screen**, and messages are only written to the server log. The whole demo
**resets every night at 03:00 IST** to fresh fictional data with recent dates, so anything a client
changes is gone the next day. Real hospitals' data is never involved.

Setting it up from zero: [docs/deployment/demo2-setup.md](docs/deployment/demo2-setup.md).

## Addresses

Render assigns the addresses. Write yours here after the first deploy:

| Website              | Address                                                         |
| -------------------- | --------------------------------------------------------------- |
| Staff & employee app | `https://healthos-demo2-web.onrender.com` (check in Render)     |
| Patient website      | `https://healthos-demo2-patient.onrender.com` (check in Render) |
| Platform console     | staff app address + `/platform`                                 |

The free server **sleeps after about 15 minutes without visitors**. The first page after that can take
about a minute to load (longer right after 03:00 IST, while it reloads the demo data). Open it a few
minutes before showing someone.

## Password and hospital code

- **Password for every email login below:** the `DEMO_PASSWORD` you set in Render. Give it to the
  people you are presenting to; it opens only this demo.
- **Hospital code** (employees and patients type it, or it comes with the QR link): `demo2`
- The staff sign-in page has a **Demo logins** box: pick a role to fill in its email.

## Logins (2 of every type)

### Platform console (the HealthOS team): `<staff app>/platform`

| Email                  | What to try                                                              |
| ---------------------- | ------------------------------------------------------------------------ |
| `platform@demo2.test`  | See all hospitals, onboard a new hospital, get the owner's one-time link |
| `platform2@demo2.test` | Same, as a second team member                                            |

### Hospital staff: `<staff app>/login`

| Role               | Emails                                                                                                             | What to try                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Owner / admin      | `owner@demo2.test`, `admin@demo2.test`                                                                             | Everything: analytics, payroll approval, users & roles, audit log        |
| Clinic manager     | `clinic@demo2.test`, `clinic2@demo2.test`                                                                          | Clinic today, doctors, patient privacy, analytics                        |
| Receptionist       | `reception@demo2.test`, `reception2@demo2.test`                                                                    | Register a patient, book, add a walk-in, call next, waiting-room display |
| Doctor             | `doctor@demo2.test` (Dr. Kavya), `doctor2@demo2.test` (Dr. Arjun)                                                  | "My queue": call, start, done. Also their own attendance and payslips    |
| Nurse              | `nurse@demo2.test` (Nisha), `nurse2@demo2.test` (Pooja)                                                            | Queue and patient lookup, own attendance                                 |
| HR manager         | `hr@demo2.test`, `hr2@demo2.test`                                                                                  | Employees (and Excel upload), attendance, leave, messages                |
| Payroll manager    | `payroll@demo2.test`, `payroll2@demo2.test`                                                                        | Salaries, last month's approved payroll, payslip PDFs                    |
| Department manager | `manager@demo2.test` (Meena: Imran, Leela, Kiran), `manager2@demo2.test` (Vikram: Ravi, Sara, Divya, Nisha, Pooja) | My team, approve leave and corrections, message the team                 |

### Employees: `<staff app>/employee-login`

Company code `demo2`, then the mobile number. The code appears on screen.

| Mobile     | Name  | Team                 |
| ---------- | ----- | -------------------- |
| 9000000102 | Ravi  | Nursing (Vikram)     |
| 9000000103 | Sara  | Nursing (Vikram)     |
| 9000000108 | Divya | Nursing (Vikram)     |
| 9000000104 | Imran | Front office (Meena) |
| 9000000106 | Leela | Front office (Meena) |
| 9000000107 | Kiran | Front office (Meena) |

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
| 9000000203 | Fatima                                                                         |
| 9000000204 | Gopal                                                                          |
| 9000000205 | Neha                                                                           |
| 9000000206 | Arun                                                                           |

### Registering new people during the demo

Because the demo has no SMS account, the code appears on screen for **any** mobile number, so a client
can register themselves as a patient or be added as an employee with their own number and sign in
straight away. Everything is deleted at the nightly reset.

The platform console can onboard a new hospital too; the owner's one-time link is shown on screen.

## What's already in the demo

- 12 employees in 3 departments. **Last month:** full attendance with some late arrivals, half days and
  absences, and an **approved payroll** with payslips.
- Leave: Ravi's request was **approved by Vikram**; Sara's is **waiting**.
- Messages from HR to everyone and from Vikram to Ravi; payslip-ready notices.
- 2 doctors with timings, today's bookings and walk-ins, two weeks of past visits for analytics.
- 11 patient records, including two families, one family member waiting for the hospital's check, and
  one possible duplicate ("Aasha Demo") in **Patient privacy → Duplicate review**.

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
8. **Platform console** (`platform@demo2.test`): onboard a new hospital and see the one-time owner link.

## What the demo cannot show

- **WhatsApp** booking and registration (they need a Meta business account); WhatsApp messages are only
  logged.
- Real **SMS** delivery (codes are shown on screen instead).
- Claim files are kept on the demo server's temporary disk and disappear on restart.
