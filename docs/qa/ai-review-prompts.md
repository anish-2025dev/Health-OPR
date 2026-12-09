# Independent AI review: prompts

Prompts for an independent review of `main` by several AI coding agents (for example OpenAI Codex
or ChatGPT with the repository, Gemini CLI or Gemini Code Assist, and a fresh Claude Code session
that has no memory of building it). Each one reviews from a different angle; the findings come back
to the owner and are **verified against the code before anything changes** (section 5). Nothing an
AI reports is accepted on its word.

Use them after every larger release, not only once.

## 1. How to run a review

1. Give the agent a fresh clone of the repository on branch `main` (read access is enough; it must
   not push). Note the commit: `git rev-parse --short HEAD`.
2. Paste **the shared rules (section 2)** first, then **one track prompt (section 3)**. One track
   per conversation: a long mixed review gets shallow and starts guessing.
3. Save the answer as `review-<tool>-<track>-<date>.md` (for example
   `review-gemini-C-2026-12-10.md`) and bring the files back for verification.

Suggested split (every track gets at least two different tools; a finding two tools make
independently is stronger evidence):

| Track                                         | Needs the app running | Suggested tools        |
| --------------------------------------------- | --------------------- | ---------------------- |
| A. Usability and daily workflow               | yes (best)            | Gemini, Claude (fresh) |
| B. Purpose: why does each thing exist         | no                    | GPT, Gemini            |
| C. Gaps: what is missing and why it is needed | no                    | GPT, Gemini, Claude    |
| D. Architecture and future readiness          | no                    | GPT, Claude (fresh)    |
| E. Security, privacy and tenant isolation     | optional              | GPT, Claude (fresh)    |
| F. Business-rule correctness (try to break)   | yes (tests)           | Gemini, GPT            |
| G. Test quality                               | yes (tests)           | Claude (fresh), GPT    |
| H. Documentation truthfulness                 | no                    | Gemini, GPT            |

## 2. Shared rules (paste before every track)

```text
You are reviewing HealthOS, a multi-tenant SaaS for hospitals and clinics in India, as an
independent senior reviewer. It handles patient data and employee payroll, so correctness,
privacy and tenant isolation matter more than style.

Repository: this clone, branch `main`. Report the commit you reviewed (`git rev-parse --short HEAD`).

Read first, in this order, before forming any opinion:
1. AGENTS.md (engineering rules and hard rules)
2. docs/PROJECT_CONTEXT.md (what is built, every owner decision and why, what is NOT built: §13)
3. docs/owner-decisions.md and docs/adr/*.md (deliberate decisions; do not report a documented,
   deliberate decision as a bug, but you may argue against it, marked as "challenges decision X")
4. docs/healthos-platform-project-spec.json (the original requirements)
5. docs/architecture/README.md, docs/roadmap.md, docs/api.md

What the product is (verify in the code, do not trust this summary either):
- One Node 22 API (Express 5, ES modules, Knex, PostgreSQL 17 with row-level security, Redis) and
  React 19 web apps, in one monorepo. Products: Suntek-HRS (HR and payroll, code SUNTEK_MGT),
  Suntek-OPR (hospital: reception, patients, appointments and tokens, IPD beds, billing with GST,
  pharmacy, lab, nursing, clinical notes and prescriptions, intelligence dashboards; SUNTEK_OPS),
  and the Suntek platform console (onboarding hospitals). Patients use a separate patient website
  and WhatsApp.
- API code: apps/api/src/shared/<module>/ and apps/api/src/products/<key>/modules/<module>/ as
  routes -> service -> repository.
  Migrations: apps/api/src/db/migrations. Roles and permissions:
  apps/api/src/shared/staff-access/permissions.js. Web: apps/web/src (app, mgt, ops, patient,
  platform, features/<feature>). Tests: apps/api/tests (unit), apps/api/tests/integration,
  apps/api/tests/db (pgTAP), apps/web/src/**/*.test.jsx, e2e/tests (Playwright).

Rules for you:
- Read-only. Do not commit, push, open pull requests or change files outside a scratch folder.
- Never connect to staging or production, never read or print .env files or secrets, never use real
  patient or employee data. The fictional sample hospital is the only data.
- EVIDENCE OR NOTHING. Every finding cites at least one `path:line` and quotes at most 3 lines from
  it. If you cannot find code that proves a claim, either leave it out or label it
  "UNVERIFIED (could not find in code)". Never describe a file, function, route or test you have not
  opened. If a file you expected does not exist, say so: that is a finding, not something to invent.
- Separate what you OBSERVED (read in code, ran and saw) from what you INFER. Never claim you ran a
  command or test unless you ran it; paste the command and the relevant output lines.
- Indian law, regulation and standards (DPDP Act 2023, ABDM, NABH, Clinical Establishments Act, GST,
  EPF, ESI, Professional Tax, Drugs and Cosmetics rules, NDPS, etc.): name the specific source
  (act, section or rule, circular, date). If you are not sure a requirement exists or applies, mark
  it "LEGAL: TO VERIFY" and say what to check. Never invent rates, thresholds, dates or section
  numbers. Statutory payroll values are deliberately data, not code (ADR 0007).
- Prefer fewer, well-proven findings over many guesses. Say plainly when something is good.

Output format (exactly this, so findings can be verified one by one):

# Review: <track letter and name>
Tool: <your name and model>, commit: <sha>, date: <date>
Scope covered: <what you read or ran>. Not covered: <what you skipped and why>.

## Findings
For each finding:
### <TOOL>-<TRACK>-<NN>: <one-line title>
- Severity: critical | high | medium | low | idea
- Kind: bug | risk | gap | unnecessary | usability | docs | test | challenges-decision
- Evidence: `path:line` + quote (max 3 lines); commands run + output if any
- Observed or inferred: <which, and how sure (high/medium/low)>
- Real-world impact: <who is affected in an Indian hospital or HR team, and how>
- Suggested change: <smallest change that fixes it>
- How to verify the fix: <a test or a manual step>

## Things that are good (keep them)
## Questions for the owner (decisions only the owner can make)
```

## 3. Track prompts

### A. Usability and daily workflow

```text
TRACK A: Usability and daily workflow.

Goal: judge whether real people in an Indian hospital could do their daily work quickly and
without mistakes. Think of a busy OPD at 10 a.m., a receptionist with a queue, a nurse on a night
shift, an HR person at month end, a patient on a cheap Android phone with weak data.

If you can run the app (best):
  make setup && make up && make migrate && npm run seed:sample && make dev
  (seed:sample prints fictional logins for every role once; staff app http://localhost:5173,
  patient website http://localhost:5174; OTPs and SMS are printed in the API terminal).
If you cannot run it, walk the same journeys by reading the pages in apps/web/src and the API they
call, and say so in "Scope".

Walk these journeys as each person, counting clicks and screens, and noting every point where the
person could be confused, slowed down or make an unsafe mistake:
1. Receptionist: register a new walk-in patient (check what happens with a similar name and birth
   date), book for tomorrow, issue a token today, take a payment, print a bill.
2. Doctor: see own queue, open a patient, write and sign a consultation note with a prescription,
   order a lab test.
3. Nurse: find a ward patient, record vitals, correct a wrong reading, see flagged readings.
4. Pharmacist: dispense a signed prescription; receive stock; see expiry alerts.
5. Lab technician: collect a sample, enter and release results.
6. Clinic manager / owner: morning overview, then the owner dashboard and hospital intelligence.
7. HR manager: add an employee, approve leave, fix an attendance correction.
8. Payroll manager: prepare last month's payroll; try to approve it (should be refused) and say if
   the refusal is understandable.
9. Employee: sign in with a phone code, mark attendance, apply for leave, download a payslip.
10. Patient: open the patient website, sign in, add the hospital by code, book, see the token.
11. Suntek platform admin: onboard a new hospital and hand over the owner link.

For each journey report: steps and screens, wording that is unclear for non-technical staff, missing
confirmations before irreversible actions, error messages that do not say what to do next, places
where a wrong patient could be selected, mobile (360 px wide) problems, slow or heavy screens,
accessibility problems (keyboard, labels, contrast, screen reader), and Indian context issues
(names, phone formats, rupee formatting, dates, languages: is Hindi or a regional language needed?).

Also judge: is each role's first page the right one? Are menus showing only what the role can use?
```

### B. Purpose: why does each thing exist

```text
TRACK B: Purpose audit. "If something is there, why is it needed in real life?"

Goal: find features, screens, fields, settings, permissions, tables, scripts, dependencies and docs
that have no clear real-world reason, are duplicated, or are more complex than an Indian hospital or
HR team needs. Over-building costs money, adds bugs and confuses users.

Method:
1. List the modules in apps/api/src/shared and apps/api/src/products/*/modules, the web pages (apps/web/src/app/App.jsx and the
   mgt/ops/patient/platform apps), the migrations, the scripts in apps/api/scripts and scripts/, and
   the dependencies in every package.json.
2. For each item, write in one line: who uses it, when, and what real problem it solves. Name the
   role (receptionist, doctor, nurse, pharmacist, lab technician, clinic manager, owner, HR manager,
   payroll manager, finance, department manager, team leader, employee, patient, Suntek admin).
3. Report as findings only the items where the answer is weak:
   - no real user or no real moment of use;
   - two features doing the same job (say which one to keep);
   - complexity out of proportion (for example a setting nobody will change, a permission split no
     hospital needs, an abstraction with one implementation and no planned second);
   - unused code, unused dependencies, unused database columns or tables (prove "unused" by
     searching the whole repository; quote the search you ran);
   - demo-only or experiment leftovers in the product (AGENTS.md says demo code never enters main).
4. Respect owner decisions in docs/owner-decisions.md and PROJECT_CONTEXT.md §3: if you think one
   is unnecessary, report it as "challenges-decision" with the real-world argument.

Also list the 10 features that clearly earn their place, so they are not cut by mistake.
```

### C. Gaps: what is missing and why it is needed

```text
TRACK C: Gap analysis. "If something is missing, what is it and why is it needed?"

Goal: find what a real small-to-mid hospital or clinic in India (10 to 200 beds, one to a few
branches) and its HR team would need on day one or within the first year, that HealthOS does not
have. First read PROJECT_CONTEXT.md §13 "Not built / open items" and docs/roadmap.md: a gap already
listed there is not a new finding (you may say it should be higher priority, and why).

Check at least these areas, and for each gap say who needs it, how often, what they do today
without it (paper, Excel, another system), and the risk of not having it:
1. Hospital operations: OPD, IPD (admission to discharge, bed transfers, discharge summary),
   emergency/casualty, OT scheduling, day care, referrals, follow-ups, MLC (medico-legal) cases,
   death and birth records, consent forms, diet, housekeeping/linen, ambulance.
2. Clinical: allergies, problem list, vitals history, ICD-10 coding, drug interaction or allergy
   checks, medication administration record for IPD, handover between shifts, critical lab value
   alerts to the doctor.
3. Pharmacy and stores: purchase orders, suppliers, GRN, batch and expiry (FEFO), returns, Schedule H
   / H1 / X register and NDPS records, narcotics control, inventory for non-drug consumables.
4. Lab and imaging: sample barcodes, machine interfacing, radiology (reports, PACS links), outsourced
   tests, NABL-style reference ranges by age and sex.
5. Billing and money: packages, insurance and TPA claims, PM-JAY/CGHS/ECHS or state schemes,
   advances and deposits, refunds, credit notes, discounts with approval, day-end cash closing,
   GST invoices and e-invoicing where it applies, accounting export (Tally etc.).
6. Patients: ABHA / ABDM linking, health records sharing with consent, appointment reminders,
   feedback and complaints, languages, accessibility, family accounts.
7. HR and payroll: shift rosters for 24x7 wards, overtime, night allowance, doctor fee-sharing or
   visiting consultant payouts, contract staff, Form 16, PF/ESI returns and challans, PT, LWF,
   gratuity, full and final settlement, appraisals, training and licence expiry (nursing council,
   medical council registrations).
8. Compliance and governance: DPDP Act 2023 duties (notice, consent, rights requests, breach
   notification, retention), audit trails, NABH documentation, biomedical waste records, incident
   reporting, data export for the hospital if it leaves.
9. Operations of the SaaS: backups and restore per hospital, uptime monitoring, support access with
   consent, billing of hospitals by Suntek, onboarding data import (patients, employees, stock).

Before reporting a gap, search the code to make sure it is really missing (quote the search). Mark
every legal or regulatory claim with its source or "LEGAL: TO VERIFY". Finish with a ranked top 15:
what to build first and why, considering effort, risk and how many hospitals need it.
```

### D. Architecture and future readiness

```text
TRACK D: Architecture and future readiness.

Goal: judge whether the structure will hold for the next three years: more hospitals, more
branches, more products in the same repository (retail, factory, other verticals are planned on the
same shared core), more developers, and separate deployments per product later.

Read docs/architecture/README.md, docs/adr/*.md, apps/api/src/app.js, apps/api/src/api/v1/index.js,
apps/api/src/products/*/routes.js, apps/api/src/shared/platform.routes.js, apps/api/src/core, apps/api/src/shared/subscriptions,
apps/api/tests/product-boundaries.test.js, apps/web/vite.config.js and deploy/oracle.

Assess, with evidence:
1. Module boundaries: does any HR module import a hospital module or the reverse (the boundary test
   claims not; check what it actually checks and what it misses: SQL joins across product tables,
   shared tables, web imports)? Is "shared" really shared, or a dumping ground?
2. Adding a new product (for example retail): list exactly which files must change today. Is there
   a registry, or is product knowledge scattered (permissions, navigation, gates, seeds, test lists,
   CI)? What would make this a one-folder change?
3. Tenancy: organization_id + RLS forced on every tenant table? Find any tenant table without RLS
   (check migrations and apps/api/tests/db). Are withTenant/withSystem used correctly (withSystem
   never for tenant data in request handlers)?
4. Data model: tables that will not scale (unbounded growth without indexes or partitioning, audit
   log size), missing indexes for the common queries, money as numeric, timestamps as timestamptz.
5. Runtime: one VM with Docker Compose. What breaks first at 10x and 100x hospitals? Connection
   pooling, Redis use, background jobs, file storage, PRODUCT_MODE for separate services.
6. Integrations through adapters (SMS, WhatsApp, storage): could a vendor be swapped in one place?
   Where would ABDM, payment gateways or accounting exports plug in?
7. Operability: logging, metrics, health checks, backups and restore, migrations on deploy, rollback.
8. Developer experience: how long to understand a module, consistency between modules, dead
   patterns, file sizes that are too large to maintain (list the biggest files and why).

For each risk give: what breaks, at roughly what scale, the cheapest fix now vs later, and whether
it blocks the multi-product plan. End with: "Do now", "Do before the next product", "Can wait".
```

### E. Security, privacy and tenant isolation

```text
TRACK E: Security, privacy and tenant isolation.

Goal: find ways one hospital could see another hospital's data, a role could do more than it
should, a patient's data could leak, or the system could be abused. This is a review, not an attack:
run only against your local copy with fictional data.

Check, with evidence (path:line), at least:
1. Tenant isolation: every repository query filters by organization AND runs in withTenant; RLS is
   enabled and FORCED on every tenant table (apps/api/src/db/migrations, apps/api/tests/db). Look for
   withSystem in request paths, raw SQL without organization filters, joins that could cross tenants.
2. Authorization: every route checks permission on the server (apps/api/tests/integration/
   route-authorization.test.js claims every route is covered; verify how). Object ownership
   (IDOR/BOLA): a user editing another user's object by changing an ID (doctor notes, tasks, claims,
   payslips, patient records, family members on the patient site).
3. Authentication: password hashing, lockout, OTP length, expiry, attempt limits and rate limits,
   session and refresh tokens, cookie flags, CSRF protection, password reset and invite links
   (single use, expiry), the platform console sign-in.
4. Input handling: zod validation at every route, SQL injection (raw queries with interpolation),
   file uploads (type, size, storage, filenames), CSV import, PDF/print views (HTML injection).
5. Privacy (DPDP Act 2023 duties, "LEGAL: TO VERIFY" where unsure): data minimisation per role,
   masked phone numbers, logs never contain OTPs, passwords, tokens, bank details, PAN, Aadhaar, UAN
   (check REDACT_PATHS in apps/api/src/core/logger.js against every field that holds them),
   notifications never contain medical details, patient identity never merged by phone or name,
   retention and deletion, audit logs without clinical values.
6. Secrets and config: no secrets in the repository or in VITE_* variables, .env.example has only
   placeholders, production refuses unsafe settings (apps/api/src/config).
7. Dependencies and deployment: npm audit, Docker images, Caddy headers (CSP, HSTS), exposed ports,
   database and Redis not reachable from outside (deploy/oracle).

For every finding give a concrete abuse scenario (who does what, with which request) and the fix.
If you write a proof-of-concept test, keep it in a scratch folder and paste it.
```

### F. Business-rule correctness

```text
TRACK F: Business-rule correctness. Try to break the rules.

Goal: find inputs or sequences where the system gives a wrong answer that costs money, harms a
patient or breaks a legal record. Read docs/PROJECT_CONTEXT.md §8 "Key business rules by area"
first, then the services and their tests.

You may run the tests: `make up && npm test && npm run test:integration --workspace apps/api`.
Write any new test in a scratch copy, not in the repository, and paste it with its output.

Attack at least:
1. Payroll: proration for joiners and leavers mid-month, unpaid leave, attendance corrections after
   approval (must become adjustments), rounding (money must never be a JS float), statutory values
   taken from effective-dated rules (never hardcoded), finalized payroll immutable, approval only by
   owner/admin, double approval, loans and advances recovery.
2. Leave: balances across the year boundary, half days, overlapping requests, concurrent approvals,
   holidays and weekly offs inside a leave.
3. Attendance: time zones (stored UTC, shown in the organization's zone), night shifts crossing
   midnight, devices and geofence/selfie rules if present.
4. Appointments and tokens: double booking under concurrency, idempotency keys reused with a
   different body, token numbering per doctor/day, cancellation and no-show, doctor's own queue only.
5. Billing: GST from effective-dated tax rules, rounding per line vs per bill, partial payments,
   refunds, a dispense or lab order always billed exactly once, bills after discharge.
6. Pharmacy: stock never negative, batch and expiry order, concurrent dispenses of the last units,
   write-offs.
7. Lab: result release only by the right role, corrections after release, flags vs reference ranges.
8. Nursing and clinical: corrections keep the original, signed notes immutable (addenda only),
   only the author signs, readings outside the stay refused.
9. Patients: duplicate detection never auto-merges; WhatsApp registration only through its privacy
   flow (ADR 0010).

For each finding: exact steps or request sequence, expected vs actual result, and the rule or
decision it breaks (cite the document line).
```

### G. Test quality

```text
TRACK G: Test quality. "Would the tests catch a real bug?"

Goal: find tests that pass even when the feature is broken, important rules with no test, and
flaky tests. The test inventory is in docs/qa/README.md; coverage floors are in the vitest configs.

Run: `make up && npm test && npm run test:integration --workspace apps/api` (and `npm run e2e` if you
can). Record the counts.

Then:
1. Mutation spot checks: pick at least 10 important rules (tenant isolation, permission checks,
   payroll immutability, money rounding, idempotency, signed-note immutability, stock never
   negative, OTP expiry, phone masking, audit without clinical values). For each, change the
   production code in a scratch copy so the rule is broken, run the relevant tests, and report
   whether a test failed. A rule whose break is not caught is a finding. Paste the change and output.
2. Weak assertions: tests that only check status codes, "length > 0", "toBeDefined", snapshots that
   would accept wrong values, mocks of the very code under test.
3. Missing tests: business rules in PROJECT_CONTEXT.md §8 with no test (quote the rule and show the
   search for a test).
4. Flakiness: dependence on the current date, time of day, random values, test order, or timing
   (sleep). Run suspicious files several times.
5. Skipped, disabled or quarantined tests (`.skip`, `.only`, `todo`, commented-out tests), and any
   test that was loosened instead of fixed (check git log -p for recent test changes).
```

### H. Documentation truthfulness

```text
TRACK H: Documentation truthfulness. "Do the documents describe the code that exists?"

Goal: future developers and AI agents will trust these documents. Every false statement is a
future bug or a hallucination. Check that what the documents say is true in the code.

Documents: README.md, AGENTS.md, docs/PROJECT_CONTEXT.md, docs/architecture/README.md,
docs/architecture/tenancy-model.md, docs/roadmap.md, docs/api.md, docs/openapi, docs/adr/*.md,
docs/owner-decisions.md, docs/qa/README.md, docs/operations/*.md, docs/deployment/*.md,
docs/requirements/*.md, .env.example.

Method:
1. Take each concrete claim (a file path, a command, an endpoint, a permission, a table, a number
   of tests, an environment variable, a rule like "X is immutable") and check it in the code.
2. Report: claims that are false; paths, commands or variables that do not exist; endpoints in
   docs/api.md or the OpenAPI file that do not exist in the routes, and routes missing from them;
   permissions in PROJECT_CONTEXT.md §7 that differ from permissions.js; environment variables used
   in apps/api/src/config but missing from .env.example (or the reverse); outdated counts and dates;
   contradictions between two documents.
3. Report places where the code does something important that no document mentions.
4. Do not report style or wording preferences. Truth only.

Group findings by document. For each: the claim (quote), the truth (path:line), and the corrected
sentence.
```

## 4. Prompt for the agent's final step (optional, paste after its review)

```text
Re-check your own findings now. For each one, open the cited path:line again and confirm the quote
is exact and supports the claim. Remove or mark "UNVERIFIED" anything you cannot confirm. Then give
the final list.
```

## 5. Verifying the findings

Bring the `review-*.md` files back. Each finding is checked against the code at the reviewed commit
and marked:

| Verdict        | Meaning                                                           |
| -------------- | ----------------------------------------------------------------- |
| Confirmed      | the evidence is real and the impact holds                         |
| Partly         | real, but smaller or different than described                     |
| Already known  | true, and already listed in PROJECT_CONTEXT.md §13 or the roadmap |
| Decision       | contradicts a documented owner decision; the owner decides        |
| Not reproduced | the cited code or behaviour is not there (possible hallucination) |
| Wrong          | the claim is false                                                |

Confirmed and partly confirmed findings become proposed changes, grouped by phase and approved by
the owner before any work starts (AGENTS.md workflow). Anything touching patient safety, privacy,
payroll correctness or legal compliance is asked about first, never fixed silently.
