---
title: "Suntek Platform — Final Consolidated Architecture Blueprint"
subtitle: "Reconciles three AI architecture reviews against the code of anish-2025dev/Health-OPR (main f4c738e)"
date: "30 November 2026"
---

# 0. Document control

| Item | Value |
|---|---|
| Purpose | One final decision document: which architecture to build, whether to start a new project or evolve the current one, what to fix first, and how to prove it works |
| Code baseline | `main` `f4c738e` (2026-11-24). `demo2` `ac22214` read only, never modified |
| Inputs reviewed | **Review A** — Claude detailed specification (this package, `03-detailed-reference/`), cloned `main` + all branches. **Review B** — `HEALTH_OPR_ARCHITECTURE_AUDIT.md`, `IMPLEMENTATION_ROADMAP.md`, `ARCHITECTURE_DIAGRAMS.md` (Gemini/Antigravity workspace; read a `.git`-less **`demo2` snapshot** only). **Review C** — `Suntek_Ecosystem_Architecture_and_Migration_Specification.pdf` (ChatGPT, GitHub connector, `main` + `demo2` SHAs, no execution). **Review C2** — `Current Architecture (Demo 2).pdf` (ChatGPT, written **without code access**) |
| Method | Every high-severity claim from B and C was re-checked against `main` source in this pass (§3). Nothing in the repository was changed. No tests were executed (no package installs or database in this environment) |
| Precedence | This document overrides the three reviews and the detailed reference wherever they differ |

Evidence labels: **[Verified-main]** checked in `main` source by this pass · **[Reported]** stated by a review, not re-checked here · **[Fixed-main]** reported on `demo2` but already fixed on `main` · **[Disputed]** contradicted by the code · **[Decision]** final decision of this blueprint.

\newpage

# 1. The answer: change the existing project — do not start a new one

**Decision [Decision]: evolve the existing `Health-OPR` repository in place, using a strangler approach, and add the missing testing layers to it. Do not create a new project.** It is the easier option *and* the safer one.

## 1.1 Why the existing project is the easier path

What already exists in `main` and would have to be rebuilt in a new project before it could serve a single hospital **[Verified-main]**:

| Asset in `main` | Size | Cost to recreate in a new project |
|---|---|---|
| Business rules: payroll engine (BigInt paise), effective-dated statutory rules, LOP/late penalties, leave approvers, loans with payroll deductions, booking with row locks, queue, consent/DPDP requests, WhatsApp registration bot | ~21.8k lines API source in 27 modules, ~251 route handlers | Highest risk: every rule was decided by the owner (§3 of `PROJECT_CONTEXT.md`); re-implementing invites new payroll and privacy bugs |
| Database: 32 migrations, **73 tables**, forced RLS, composite tenant FKs, immutability/append-only triggers | 32 files | Medium; schema can be reused but must be re-proven |
| Tests: unit, integration on real PostgreSQL, pgTAP, concurrency, contract (OpenAPI + Newman), Playwright E2E + axe, ZAP, route-authorization matrix | **108 test files, ~18.8k lines** | High; this is the single most valuable asset for a safe refactor |
| CI/CD: lint, tests, builds, Trivy, Semgrep, gitleaks, npm audit, SonarQube, deploy-kit with backup/restore drill, staging kit, QA gate | 4 workflows | Medium |
| Oracle deployment kit: Caddy TLS, TLS PostgreSQL with NOBYPASSRLS role, backups with `age`, restore drill, rollback | `deploy/oracle` | Medium |
| Web: 3 working surfaces (staff, patient, platform), ~34k lines | — | Medium–high |

A new project "with all possible testing like a real architecture" would spend its first months re-reaching today's feature parity, then still need data migration, re-certification of payroll results and re-testing of tenant isolation. The testing that the new project would have is exactly what can be **added to the current repository** (§7), where it protects existing behaviour while the structure changes.

## 1.2 Side-by-side

| Criterion | A. New project (greenfield, target architecture from day 1) | B. Evolve existing (recommended) |
|---|---|---|
| Time until a hospital can use it | 4–6 months to parity (estimate) before any value | Usable continuously; Phase 0 fixes land in 1–2 weeks |
| Risk to payroll/consent correctness | High: rules re-implemented from scratch | Low: rules kept; refactors guarded by existing tests |
| Testing | Written from zero | Existing 108 test files kept; new layers added (isolation matrix, failure injection, load, PITR) |
| Data migration | Needed (export/import, reconciliation) | None until a schema move, done with expand/contract |
| Architecture quality at the end | Same target | Same target |
| Parallel maintenance | Two codebases until cut-over (bug fixes twice) | One codebase |
| Ability to stop halfway | Little value until finished | Every phase is independently useful |
| Fit with AI-agent development | Agents generate a lot of new code with no safety net | Agents work phase by phase against a strong test suite (existing `AGENTS.md` workflow) |
| **Overall** | Harder, slower, riskier | **Easier, faster to value, safer** |

## 1.3 When a new project *would* be right

Only if one of these becomes true: the stack itself has to change (e.g. a mandated language/framework), a customer contract requires a clean-room codebase, or more than half of the business rules are being redesigned anyway. None applies today.

## 1.4 How "evolve in place" works in practice

1. Keep the repository, history, CI and deployment kit.
2. Fix verified defects first (Phase 0, §6).
3. Restructure *inside* the same repository towards the target folder layout (`modules/{platform,identity,hrs,opr}`, `packages/*`, `apps/{server,worker,web-*}`) one module per pull request, with existing tests unchanged as the safety net.
4. Add the missing test layers (§7) as their own CI stages before the risky phases that depend on them.
5. Split runtime and data only when the evidence gates in §5.3 are met.

# 2. How the three reviews compare

## 2.1 Quality of each input

| Review | Access | Strengths | Weaknesses | Weight in this blueprint |
|---|---|---|---|---|
| **A** Claude | Full clone of all branches, Git history, PRs, CI results | Branch/history analysis, demo2→main drift, platform-level risks (PITR, MFA, keys, jobs, outbox), cost-aware target | Missed several handler-level defects later confirmed (payroll branch scope, statutory CSV, invite token logging, webhook raw body on `/ops`, leave TOCTOU, double payroll run); table count understated (67 vs 73) | High for architecture, branches, infrastructure |
| **B** Gemini/Antigravity | `demo2` file snapshot only, no Git | Deepest line-level bug hunt (payroll maths, races, IDORs, frontend defects), schema/index gaps | Could not see `main`/`qa`; some findings are `demo2`-only or already fixed on `main`; target is closer to microservices (separate DB per product in Phase 4, Redis Streams bus) than the evidence supports; a few claims disputed | High for defect list (after re-verification), low for target sizing |
| **C** ChatGPT spec | GitHub connector on `main` and `demo2` SHAs, no execution | Clear product-boundary rules, risk catalogue (entitlement outage, event ordering, product shutdown, data-class mixing, restore mismatch), evidence-gated extraction, strong acceptance tests | Target "database per product service" and product extraction as default end state is heavier than current scale needs; few concrete code findings | High for principles and acceptance tests |
| **C2** ChatGPT "Demo 2" | **No code access** | Generic trade-off discussion | Its assumptions are wrong for this code base (claims no tenant checks / no central identity) | **Not used** |

## 2.2 Where all reviews agree (treat as settled)

1. No big-bang rewrite; incremental, phased, reversible migration.
2. No Kubernetes now; Docker/VMs first.
3. Keep one monorepo; enforce module boundaries before extracting anything.
4. Global identity with multiple organization memberships; asymmetric, rotatable tokens (JWKS).
5. Transactional outbox + idempotent consumers + dead-letter handling; no distributed transactions.
6. Move background jobs out of the API process into workers.
7. Remove cross-product foreign keys and SQL (`doctors.department_id → departments`, `analytics`, auth reading `employees`).
8. Unified shell with product-owned route bundles and a shared design system.
9. Observability (metrics, traces, central logs) and load/failure/restore testing before scale claims.
10. Keep forced RLS and two-layer tenant isolation.

## 2.3 Where they disagree and the final decision

| Topic | A (Claude) | B (Gemini) | C (ChatGPT) | **Final decision** | Why |
|---|---|---|---|---|---|
| Data isolation end state | One cluster, schema per context, per-module DB roles; physical DB split only on trigger | Separate `hrs_db`/`opr_db` in Phase 4 | Database per product as the target | **Schema per context + per-module roles + separate pools now; physical database per product only when a gate in §5.3 is met** | Gives ownership, least privilege and migration independence at ~zero cost; a second database on one Always Free VM adds operations without isolating hardware failures |
| Message transport | PostgreSQL queue (`SKIP LOCKED`) + outbox | Outbox → Redis Streams | Managed queue/broker; no self-hosted Kafka | **PostgreSQL outbox + PostgreSQL job queue first**; broker only when cross-process volume or a second datastore requires it | Enqueue is transactional with the business write; Redis is configured as a cache/rate-limit store and would need durable persistence and monitoring to carry business events |
| Product extraction | On trigger (load, release cadence, team size) | Planned Phase 4 | Extract one product first, then the other | **Same image, separate processes per product behind Caddy when gates are met; separate deployables later** | Most failure isolation (process, pool, worker) comes from process separation, not from separate repos |
| Identity | Build identity module in-repo, EdDSA + JWKS | Extract standalone identity service in Phase 3 | OIDC-compatible managed provider *or* dedicated service | **Identity module inside the monorepo, OIDC-compatible token format, runnable as its own process; buy-vs-build stays an owner decision (Q-4)** | Keeps patient/employee OTP flows (India-specific) under control; leaves room to adopt Keycloak/managed IdP later |
| Entitlements | Cached per request, invalidated by events | Gateway checks | Signed short-lived entitlement snapshot with explicit offline grace | **Adopt C: entitlement version + snapshot in the access token, short TTL, risk-classed grace** | Products keep working during a control-plane outage |
| Event ordering | Envelope versioning | Envelope | Aggregate version, monotonic checks | **Adopt C: `aggregateVersion` in envelope; consumers ignore older versions** | Prevents stale overwrites |
| Product cancellation | Invisible / read-only states | Gate states | Lifecycle with read/export window, decommission, archive | **Adopt C lifecycle** (§5.2) | Prevents data loss and accidental cross-product disablement |
| API gateway | Caddy + thin BFF | API Gateway/BFF in Phase 5 | BFF with timeouts | **Caddy routing + small BFF for composed dashboards** | A gateway product adds operations without current need |

# 3. Verification of review claims against `main`

High-severity claims from Review B (made on a `demo2` snapshot) and Review C were re-checked in `main` source. File paths are relative to `apps/api/src` or `apps/web/src`.

| # | Claim (source) | Result on `main` | Evidence | Final severity |
|---|---|---|---|---|
| V-01 | Branch-scoped payroll users can see and act on org-wide runs (B W-04) | **[Verified-main]** | `modules/hr-payroll/routes.js:125` `loadRun` allows any run with `branch_id` NULL; `:712-713` lists org-wide runs to branch-scoped users; `GET /runs/:id` and `export.csv` return all items | **High** (salaries of all branches exposed within the tenant) |
| V-02 | Statutory CSV has no branch scope (B W-04) | **[Verified-main]** | `modules/hr-statutory/routes.js:399-412` loads any run of the organization; only `payroll.read` required (`:114`) | **High** |
| V-03 | Org-wide and branch payroll runs can coexist for the same month → employee paid twice (B W-11) | **[Verified-main]** | `db/migrations/…0005_payroll.js:143` `UNIQUE NULLS NOT DISTINCT (organization_id, branch_id, period_start)` permits both; `hr-payroll/service.js:149-155` does not exclude employees covered by a branch run | **High** (payroll correctness) |
| V-04 | Raw invite tokens appear in request logs (B W-03) | **[Verified-main]** | `modules/authentication/auth.routes.js:179` `GET /invite/:token`; `app.js` logs `req.url` path | **High** (credential in logs) |
| V-05 | WhatsApp webhook signature fails on `/api/v1/ops/webhooks/whatsapp` (B W-02) | **[Verified-main]** | `app.js:66` stores `rawBody` only for `/api/v1/webhooks/`; root path works | **Medium** (breaks only if Meta is pointed at the `/ops` URL) |
| V-06 | Leave decision reads state before locking (B W-12) | **[Verified-main]** | `modules/hr-leave/routes.js:517-523` reads `r`, then `forUpdate()`, then checks the stale `r.status` | **Medium** (double decision under concurrency) |
| V-07 | Branch-scoped HR can read all sent messages (B W-05) | **[Verified-main]** | `modules/messages/index.js:283-285` filters only by `employees.manage`, not branch | **Medium** |
| V-08 | Unassigned-branch tasks visible across branches (B W-05) | **[Verified-main]** | `modules/tasks/service.js:14-15` `!task.branch_id` counts as in-branch | **Low–Medium** |
| V-09 | Patient site bundles staff queue code (B W-10) | **[Verified-main]** | `patient/PatientApp.jsx:24` imports `TrackPage` from `features/clinic/QueuePages` | **Medium** (bundle isolation) |
| V-10 | Standalone platform build crashes (B W-01) | **[Verified-main]** | `platform/PlatformApp.jsx:591` named export only; `app/Root.jsx:22` `lazy()` needs default | **Low** on `main` (that build is not deployed; console runs inside the staff app) |
| V-11 | Patient detail crashes after status change (B W-09) | **[Disputed]** | `features/patients/PatientsPages.jsx:389` calls `refresh()` → `setQueryData(key, undefined)`; in TanStack Query v5 (`5.108`) an `undefined` update is ignored, so no crash, but the detail view stays stale | **Low** (stale view) |
| V-12 | Booking idempotency race returns 500 (B W-12) | **[Fixed-main]** | QA Q5 re-checks the key under the doctor lock and maps the `idempotency_key` constraint (`modules/clinic/service.js:65`) | Closed |
| V-13 | Self-cancel of leave skips payroll lock (B W-12) | **[Verified-main] but limited** | `hr-leave/routes.js:326-363` allows self-cancel only before leave starts (`:344`) | **Low** |
| V-14 | Platform tokens lack `sid` (A F-06, B W-06) | **[Verified-main]** | `modules/platform/index.js:42-69,216-233` | Medium |
| V-15 | Login lockout counter race (A F-30, B W-06) | **[Verified-main]** | `auth.service.js` read-then-`+1` | Low–Medium |
| V-16 | OTP issue cooldown race (B W-08) | **[Verified-main]** | `modules/otp/index.js:98-126` counts recent codes without locking the employee row | Low–Medium (double SMS) |
| V-17 | Employee-only OTP account can receive staff roles (B W-07) | **[Reported]** plausible | Employee users have no email/password (`employee-login.js:141`); role assignment path not re-tested | Medium — verify with a test first |
| V-18 | Payroll maths: partial-month LOP, half-day paid leave, one-time policy double count, statutory proration (B W-11) | **[Reported]** | Not re-derived in this pass | **High until disproved** — must be checked with the payroll adviser's worked examples |
| V-19 | 8 module cycles (B) | **[Verified-main]** consistent with A's graph | Import scan | Low |
| V-20 | 73 tables (B) vs 67 (A) | **B correct** | 67 raw `CREATE TABLE` + 6 `createTable` | — |
| V-21 | "Demo 2 has no tenant checks / no identity layer" (C2) | **[Disputed]** | Forced RLS + `withTenant` + per-request auth context | — |
| V-22 | `demo2` fixes (invisible products, admin peer protection, owner-only powers) missing on `main` (A F-01/F-02) | **[Verified-main]** | `staff-access/permissions.js:187`, `subscriptions/gate.js` | High |

# 4. Final consolidated risk register

Deduplicated from A (F-xx), B (W-xx) and C (R-xx). Priority: **P0** fix before any real customer data · **P1** before go-live/scale-up · **P2** during restructuring · **P3** strategic.

| ID | Risk | Sources | Priority | Phase |
|---|---|---|---|---|
| FR-01 | `demo2` product/security fixes not on `main` (admin peer takeover, invisible products, owner-only powers) | A F-01/F-02/F-10 | P0 | 0 |
| FR-02 | Branch-scope leaks in payroll runs, statutory CSV, sent messages, unassigned tasks | V-01, V-02, V-07, V-08 | P0 | 0 |
| FR-03 | Payroll correctness: duplicate org+branch runs; reported LOP/half-day/policy/proration defects | V-03, V-18 | P0 | 0 |
| FR-04 | Credentials in logs (invite tokens); redaction gaps reported for `temporaryPassword`, `currentPassword`, `newPassword`, `demoCode` | V-04, B | P0 | 0 |
| FR-05 | Concurrency: leave decision TOCTOU, OTP cooldown race, lockout counter race, reported phone-change attempt race | V-06, V-15, V-16, B W-08 | P0 | 0 |
| FR-06 | Webhook raw body only on root path; patient bundle imports staff code; standalone console build broken | V-05, V-09, V-10 | P1 | 0 |
| FR-07 | No PITR; single VM with co-located DB; RPO up to 24 h | A F-21, C R18 | P0 | 1 |
| FR-08 | No MFA for platform admins/owners/admins; console shares tenant origin | A F-04 | P0 | 1 |
| FR-09 | One root HS256 secret, no `kid`; platform/patient tokens not session-bound | A F-05/F-06, B W-06, C R4 | P1 | 1 / 5 |
| FR-10 | Provider calls inside DB transactions; bulk SMS in request; non-durable notifications; jobs in API process | A F-12–F-15, B W-15, C R13 | P1 | 2 |
| FR-11 | Rate limiting fails open; SMS pumping | A F-16 | P1 | 1 |
| FR-12 | Images built on server; deploy downtime; no metrics/traces/central logs | A F-22–F-24, C R16 | P1 | 1–2 |
| FR-13 | No load/capacity evidence; missing indexes reported by B; no `CONCURRENTLY`/`NOT VALID` migration patterns | A F-25, B §7.2 | P1 | 2 |
| FR-14 | Cross-product coupling: FK `doctors → departments`, analytics across products, auth reads `employees`, module cycles | A F-08/F-17–F-20, B W-13/W-14, C R3 | P2 | 3–4 |
| FR-15 | Per-request auth/entitlement cost; entitlement outage would block products | A F-09, C R5 | P2 | 2 / 5 |
| FR-16 | RLS bypass is app-settable session flag | A F-03, C R6 | P2 | 5 |
| FR-17 | Identity tenant-scoped (no multi-org membership, no SSO) | A F-07, B §18, C §8 | P3 | 5 |
| FR-18 | Product lifecycle semantics (cancel/suspend/archive) and data-class mixing (patient data in HR analytics/search) | C R12/R14 | P2 | 5 |
| FR-19 | Demo maintained as a fork; doc drift | A F-26/F-27, C §16 | P1 | 0 |
| FR-20 | Event duplicates/reordering and schema changes once events exist | C R9/R10 | P2 | 2 |

# 5. Final target architecture

## 5.1 Shape

**Hybrid modular monolith, one repository, one image**, with four bounded contexts — **Platform control plane**, **Identity**, **Suntek-HRS**, **Suntek-OPR** — each owning its code, PostgreSQL schema, migrations, permissions, events, jobs and tests. A separate **worker** process runs the outbox relay and job queues. Products can run as **separate processes** (`PRODUCT_MODE`) behind Caddy when the gates in §5.3 are met. See diagrams D04 (logical), D05 (outbox), D06 (deployment), D07–D09 (identity and authorization), D11 (final roadmap).

Core rule (from C, adopted): **a product may depend on platform-issued identity and entitlement contracts, but never on another product being online for its core workflows.**

## 5.2 Additions adopted from Reviews B and C

| Addition | Detail |
|---|---|
| Entitlement snapshot | Access token carries `org`, `mid`, `ent_v` and a compact product entitlement set; products verify locally; refresh every ≤ 10 min; if the control plane is down, read and low-risk writes continue for a grace window (proposed 24 h), high-risk actions (payroll approval, billing, role changes) require fresh confirmation |
| Event semantics | Envelope adds `aggregateType`, `aggregateId`, `aggregateVersion`; consumers store last applied version per aggregate and ignore older events; poison events go to dead letters with replay |
| Product lifecycle | `trial → active → grace → read_only (suspended/expired) → cancelled (invisible, export window) → decommissioning → archived`; cancelling one product never touches identity or the other product |
| Data classification | Classes: patient-identifying, patient-administrative, employee-personal, payroll-financial, statutory identifiers, operational. Rules: no patient data in HRS analytics, events carry identifiers only, global search scoped by product permission, redaction list per class |
| Per-product health | `/health/ready` reports per product and per dependency (DB pool, queue lag, providers); shell shows a product as degraded without failing the whole UI |
| Restore reconciliation | After any database restore, replay outbox events newer than the restore point and run reconciliation jobs (employee directory projection, doctor time-off) |

## 5.3 Evidence gates for heavier isolation

| Step | Do it only when | Expected cost |
|---|---|---|
| Run HRS and OPR as separate processes | One product's load/incidents measurably affect the other in staging or production, **or** release cadence conflicts block work | Low (same image, two Compose services, separate pools) |
| Separate database per product | A customer contract requires physical separation, **or** one product needs a different availability/scaling tier, **or** schema-level roles prove insufficient in an audit | Medium–high (backups, migrations, restore reconciliation per DB) |
| Message broker (RabbitMQ/NATS/managed) | Sustained cross-process events > ~100/s, or fan-out to systems outside PostgreSQL | Medium |
| Kubernetes / managed container platform | More than ~10 services or ~5 app hosts, or a platform team exists | High |

## 5.4 Target repository structure (summary)

```text
apps/      server · worker · web-staff · web-patient · web-console · cli
modules/   platform · identity · hrs · opr          (each: src/{api,application,domain,infrastructure}, public.js, events.js, migrations/, tests/)
packages/  kernel · authz · messaging · integrations · contracts (openapi, events) · ui · api-client · product-hrs-ui · product-opr-ui · test-kit
db/        bootstrap (roles, schemas, grants) · migrate.js · pgtap/
infrastructure/  compose (base, production, staging, demo overlay) · caddy · postgres (PITR) · observability · scripts · systemd
tests/     e2e · contract · isolation · concurrency · load · security · chaos
tools/     depcruise.config.cjs · codegen
docs/      architecture · adr · runbooks · requirements · PROJECT_CONTEXT.md
```

The full tree, responsibilities and current-to-target mapping are in the detailed reference (§14–§15).

## 5.5 Target logical architecture (D04)

```mermaid
flowchart TB
  subgraph Edge
    CADDY[Caddy reverse proxy: TLS, static sites, path routing, rate-limit backstop]
  end
  subgraph Frontends
    SHELL[Staff shell app: shared nav + HRS and OPR product packages]
    PAT[Patient website]
    CON[Operator console - own origin]
  end
  subgraph Runtime["API runtime (one image, per-process PRODUCT_MODE)"]
    GW[HTTP composition: /identity /platform /hrs /opr /patient]
    subgraph CP[Platform control plane]
      TEN[Tenants and onboarding]
      CAT[Product catalog]
      SUB[Subscriptions and entitlements]
      BILL[Billing adapter]
      PAUD[Central audit]
    end
    subgraph ID[Identity]
      IDN[Identities and credentials]
      MEM[Memberships and roles]
      SES[Sessions and tokens - JWKS]
      MFA[MFA and step-up]
    end
    subgraph HRSB[HRS bounded context]
      HAPI[HRS API]
    end
    subgraph OPRB[OPR bounded context]
      OAPI[OPR API]
    end
  end
  subgraph Workers["Worker processes"]
    REL[Outbox relay]
    JOB[Job runner: per-product queues, schedules]
    NOT[Notification delivery: SMS, WhatsApp]
  end
  subgraph Data["PostgreSQL cluster"]
    S1[(schema platform)]
    S2[(schema identity)]
    S3[(schema hrs)]
    S4[(schema opr)]
    S5[(schema messaging: outbox, inbox, jobs)]
  end
  OBJ[(Object storage: files, WAL archive, backups)]
  OBS[Telemetry backend: metrics, logs, traces]
  SHELL --> CADDY
  PAT --> CADDY
  CON --> CADDY
  CADDY --> GW
  GW --> CP
  GW --> ID
  GW --> HAPI
  GW --> OAPI
  CP --> S1
  ID --> S2
  HAPI --> S3
  OAPI --> S4
  CP --> S5
  HAPI --> S5
  OAPI --> S5
  ID --> S5
  REL --> S5
  JOB --> S5
  NOT --> S5
  NOT --> PROV[MSG91, Meta WhatsApp]
  HAPI --> OBJ
  Runtime --> OBS
  Workers --> OBS
```


# 6. Final roadmap

```mermaid
gantt
  title Final roadmap (indicative, one engineer + AI agents)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Fix
  0a Verified defects            :p0a, 2026-12-01, 10d
  0b Port demo2 fixes, branch policy :p0b, after p0a, 7d
  section Go-live safety
  1 PITR, MFA, keys, digest deploys, observability :p1, after p0b, 21d
  section Reliability
  2 Worker, queue, outbox, replicas, load tests :p2, after p1, 21d
  section Structure
  3 Module boundaries, repositories, lint :p3, after p2, 28d
  4 Schemas, roles, remove cross-product FK :p4, after p3, 21d
  section Platform
  5 Identity, memberships, JWKS, entitlements, lifecycle :p5, after p4, 38d
  6 Shell and product UI packages :p6, after p3, 32d
  section On evidence gate
  7 Per-product processes :p7, after p5, 18d
```

Durations are estimates for one senior engineer with AI agents and owner review. Each phase ends with an exit gate; nothing moves forward on a red gate.

| Phase | Goal | Main work | Exit gate | Est. |
|---|---|---|---|---|
| **0a** Verified defects | Close P0 code defects | V-01–V-08, V-13–V-16 fixes; verify V-17/V-18 with tests and payroll adviser examples; redaction list; invite token out of URL | Each defect has a failing test first, then a fix; CI + QA gate green | 1–2 wk |
| **0b** Port `demo2` fixes + branch policy | Product truth on `main` | Cherry-pick `0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44` + web part of `9557b61` per `CHANGES-FOR-MAIN.md`; branch protection; doc banners; demo overlay plan | Admin cannot reset admin; un-purchased product → 404; tests green | 1 wk |
| **1** Go-live safety | Safe to hold real data | PITR (WAL archiving), build-once-deploy-by-digest, MFA for privileged roles, console origin, HKDF keys + `kid`, session-bound platform/patient tokens, OTP send outside transactions, fail-closed OTP limits, observability baseline | Restore to a chosen minute ≤ 4 h; prod digest = CI digest; MFA enforced; dashboards + alerts live | 3 wk |
| **2** Worker, queue, outbox | Reliability and scale-out | `worker` process, PostgreSQL job queue, outbox/inbox with aggregate versions, notifications + bulk SMS as jobs, two API replicas + rolling deploy, index review, load tests on staging | No interval jobs in API; kill tests pass; k6 targets met | 3 wk |
| **3** Code boundaries | Enforced modules | Move to `modules/*` + repositories, break cycles, split analytics, canonical `/hrs` `/opr` prefixes, dependency-cruiser in CI | 0 boundary violations, 0 cycles, tests unchanged and green | 4 wk |
| **4** Schema ownership | Data ownership without new servers | Schemas + per-module roles + pools; remove cross-product FK (owner decision Q-6); pgTAP grants tests | `app_opr` cannot read `hrs.*`; OPR suite passes without HRS schema | 3 wk |
| **5** Identity + control plane | Multi-org users, SSO, lifecycle | Identities/memberships (expand/contract), EdDSA + JWKS, org switch, entitlement snapshot + grace, product lifecycle, system DB role replacing bypass flag | Same person in two orgs isolated; key rotation without sign-outs; lifecycle matrix green | 5–6 wk |
| **6** Shell + frontend | Unified UX, product bundles | `web-staff` shell + `product-*-ui` + `ui`; console and patient apps separate; product-unavailable states | HRS-only org loads no OPR JS; shell survives one product API down | 4–5 wk (can overlap 4–5) |
| **7** Per-product processes | Failure isolation | HRS/OPR/identity+platform processes; per-product health and SLOs | HRS stopped → OPR journeys pass (and reverse) | 2–3 wk, **on gate** |
| **8** Physical DB split | Contractual/scale isolation | Per-product database with reconciliation and restore runbooks | Independent DB outage test passes | **only on gate** |

Total for Phases 0–6: roughly 5–6 months of focused work, with a releasable product after every phase. A greenfield rebuild would need a similar or longer time just to reach today's functionality.

# 7. Final testing strategy

## 7.1 Keep what exists

Unit (calc/engine), integration on real PostgreSQL with RLS, pgTAP schema/guard tests, concurrency suite, OpenAPI contract tests + Newman, Playwright E2E with axe, ZAP, Semgrep, Trivy, gitleaks, npm audit, SonarQube, deploy-kit with backup/restore drill, QA gate. **[Verified-main: present in workflows and test folders]**

## 7.2 Add (in this order)

| Layer | What to add | Acceptance criteria | CI stage |
|---|---|---|---|
| Defect regression | One failing test per Phase 0 defect before its fix | All V-xx have tests | Per PR |
| Branch/tenant isolation matrix | Generated from route inventory: every route × {other tenant, other branch, un-entitled product, read-only product, revoked membership} | 0 leaks; branch-scoped users never see other branches' payroll, statutory, messages | Per PR |
| Payroll golden files | Adviser-approved worked examples (joiners/exiters, half days, LOP, policies, statutory) | Exact paise match | Per PR |
| Boundary lint | dependency-cruiser rules (`tools/`) | 0 violations | Per PR |
| Event contract + idempotency | JSON Schema checks; duplicate × 5 and out-of-order delivery | 1 effect; older version ignored | Per PR (from Phase 2) |
| Failure injection | Provider latency (Toxiproxy), Redis down, worker kill, product process stop, DB restart | Pool never exhausted; OTP fails closed; no lost/duplicate notifications; other product unaffected | Nightly on staging |
| Load | k6 scenarios in `starter-kit/tests/load` | p95 < 300 ms reads / < 800 ms writes, errors < 0.1 % at target load | Weekly on staging |
| PITR restore | Restore to timestamp + reconciliation | RPO ≤ 5 min, RTO ≤ 4 h | Monthly |
| Security | MFA bypass, token tampering, key rotation, authz fuzzing; external pen test | 0 open High/Critical > 7 days | Per PR + quarterly |
| Deployment verification | Digest check, smoke, synthetic journeys, automatic rollback | Rollback on red smoke | Every deploy |

## 7.3 Measurable acceptance statements (consolidated)

* Tenant A never receives Tenant B data across the full route matrix; branch-scoped users never receive other branches' records.
* One product failing (process stopped, DB unavailable, deploy in progress) does not cause 5xx or timeouts in the other product's critical journeys.
* Revoked sessions stop working on the next request for staff and within the access-token lifetime (target: next request) for patient and platform tokens.
* Duplicate events or retried requests never create duplicate bookings, payroll lines, loan repayments or messages.
* Subscription changes enforce the correct policy for all lifecycle states within 60 s, on API, patient site, WhatsApp and background jobs.
* A database can be restored to any minute in the last 35 days within 4 hours, and reconciliation reports zero unexplained differences.

# 8. What is in the final package and how to use it

| Folder | Contents | Use |
|---|---|---|
| `00-START-HERE.md` | Reading order, one-page summary | Start here |
| `01-final-blueprint/` | This document (MD, DOCX, PDF) | The decision document |
| `02-review-reconciliation/` | Claim verification table (CSV) | Trace each review claim to its status |
| `03-detailed-reference/` | Claude detailed specification (MD, DOCX, PDF) and roadmap | Deep detail: §4–§18 architecture, folder tree, contracts, identity model |
| `04-backlog/` | Phase 0 and full roadmap backlog (CSV for GitHub issues, MD) | Create issues; work in order |
| `05-adr/` | ADRs 0012–0023 in the repository's format | Copy to `docs/adr` after owner approval |
| `06-agent-prompts/` | Prompts for AI coding agents per phase, following `AGENTS.md` | Run one phase at a time; owner reviews each PR |
| `07-starter-kit/` | Boundary rules, event schemas, outbox/queue migration draft, k6 scenarios, CI job snippets, test templates | Starting points — **proposed, not executed** |
| `08-diagrams/` | D01–D11 as SVG, PNG and Mermaid source | Docs, slides |
| `09-source-reviews/` | The three original reviews as received | Audit trail |

# 9. Owner decisions (consolidated)

| # | Decision | Default if not answered |
|---|---|---|
| Q-1 | Retire `demo2` fork in favour of a demo overlay deployed from `main` tags | Keep `demo2` untouched until overlay is ready |
| Q-2 | Target scale for 12 months (hospitals, employees, OPD visits/day) | 50 × 300 × 200/day |
| Q-3 | Branch-scoped payroll: may a branch payroll manager ever see org-wide runs? | No (fix V-01/V-02 accordingly) |
| Q-4 | Identity: build in-repo (default) or managed/self-hosted OIDC provider | Build in-repo, OIDC-compatible tokens |
| Q-5 | Billing provider and GST invoicing scope | Adapter only |
| Q-6 | Doctors' departments owned by OPR or referenced from HRS | OPR owns clinical departments |
| Q-7 | Patient records limited to registering branch? | Organization-wide (today) |
| Q-8 | MFA scope and factors | TOTP mandatory for platform admins, owners, admins |
| Q-9 | Retention per data class (lawyer + payroll adviser) | Keep all; existing claim-file rules only |
| Q-10 | Backup retention | 35 days PITR + 12 monthly dumps |
| Q-11 | Paid services acceptable (registry, telemetry, PITR storage) | Free tiers where limits allow |
| Q-12 | Payroll adviser to supply worked examples for golden tests (V-18) | Block payroll go-live until supplied |
| Q-13 | Production deployers | Owner only |

---

*End of final blueprint.*
