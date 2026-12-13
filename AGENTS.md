# AGENTS.md: instructions for coding agents and contributors

**Guardrails for every agent: [`CLAUDE.md`](CLAUDE.md)** (hard stops, surgical changes, verified work).

**Start with [`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md)**: what has been built, every product
decision and its reason, the deployment state, and what is not built. Answer questions about the
project from that file and the code, never from memory, and update it whenever a feature, decision or
deployment fact changes.

Then read this file and [`docs/healthos-platform-project-spec.json`](docs/healthos-platform-project-spec.json)
before changing anything. The spec is the primary requirements document. ADRs in `docs/adr` record
deliberate departures from it, so read those too.

## Role

Work as a senior full-stack engineer and security-conscious SaaS architect. This system handles patient
and employee data for healthcare organizations in India. Correctness, tenant isolation and privacy come
before speed.

## Workflow

1. Work **phase by phase** (see `docs/roadmap.md`). Never build several phases in one pass.
2. Before each phase: inspect the repo, write a short plan listing the files to create or change, and
   get approval.
3. Implement only the approved phase and keep the app runnable (`make up && make migrate && make dev`).
4. Every schema change ships with a **Knex migration**. Every business rule ships with **tests**.
5. Work on a feature branch; the owner reviews and merges every pull request. Deployment is **Oracle
   Cloud only**; do not add Render or other hosting configuration. Branch roles (owner, 2026-12-07):
   - **Demo work** (anything for the client demo): branch from `demo_for_oracle` and open the pull
     request into **`demo_for_oracle`**, the client demo (one Oracle VM, `deploy/oracle/demo`,
     fictional data, nightly reset). Keep product commits (`demo2(port):`) and demo-only commits
     (`demo2(demo-only):`) apart, and add each product commit's row to `CHANGES-FOR-MAIN.md` in the
     same pull request.
   - **Product work for `main`**: branch from `main`, pull request into `qa` (staging), then `qa` →
     `main`, release tag and production deploy (`docs/operations/release-process.md`). A product
     change made on the demo reaches `main` by cherry-pick in a pull request into `qa`.
   - **`demo2` is frozen** (the earlier Render demo, still used by testers): never touch it.
   - **Never merge `main` into a demo branch and never merge a demo branch into `main`**; a fix moves
     between them only by cherry-pick in a pull request. One recorded exception: on **2026-12-13**
     the owner chose to rebuild `demo_for_oracle` from `qa` (after M5–M8 and the QR registration
     fix), so the demo shows the new code before `qa` → `main`. The rebuild started from `qa`, put
     back the demo-only parts (the release commit `6a3b247` reverted and ported to the new folder
     layout) and was merged into `demo_for_oracle` by pull request. It does not repeat by itself.
   - Demo-only code (nightly wipe, shared-login protection, every code on screen, demo login panel)
     never enters `main`: on `qa` and `main`, `apps/api/tests/no-demo-runtime.test.js` fails if it
     does. That test and `seed-guard.test.js` are product-only and are not on this branch.
   - **Actions minutes (owner, 2026-12-09):** open every pull request as a **draft** (a draft runs no
     CI job) and combine related work into as few pull requests as possible. Run every check
     locally first. Mark drafts "Ready for review" only when the owner opens the CI window.
6. Before declaring work done, run and pass:

```bash
npm run lint && npm run format:check && npm test && npm run build
```

```bash
npm run test:integration --workspace apps/api
```

7. Update the README, `.env.example` and API docs whenever setup, variables or endpoints change.
8. **Ask before implementing** anything ambiguous that affects patient safety, privacy, payroll
   correctness or legal compliance.

## Hard rules

- **Never commit secrets.** Only placeholders go in `.env.example`. Never put secrets in `VITE_*` variables.
- **Never invent** credentials, provider IDs, statutory rates, thresholds, effective dates or legal requirements.
- **Never hardcode statutory payroll values** (PF/EPS/ESI rates, wage ceilings, PT slabs, TDS slabs,
  gratuity rules). They live in effective-dated `statutory_rules` records with jurisdiction,
  `effective_from`/`effective_to`, `source_reference` and approval status.
- **Tenant isolation.** Every tenant-owned table has `organization_id` (and `branch_id` where it
  applies), with RLS **enabled and forced** in its migration (copy the policy from the Phase 2
  tenancy migration). Every repository query filters by the caller's tenant context **and** runs inside
  `withTenant(db, req.auth.organizationId, …)`. RLS is the second layer, never the only one. Use
  `withSystem()` only for pre-tenant lookups such as login; never in request handlers for tenant data.
  Add a cross-tenant test for every new module (`apps/api/tests/integration`).
- **Authorization on the backend.** Hiding something in the UI is not access control. Check permission
  and object ownership on every access to prevent IDOR.
- **Transactions** for booking, token generation, payroll finalization and anything that must be atomic.
- **Idempotency keys** for booking, token creation, webhook processing and payroll finalization.
- **Money** is `numeric` in PostgreSQL and handled as strings or decimal in JS. Never use JS floats for money.
- **Timestamps** are stored in UTC (`timestamptz`), alongside the organization/branch timezone.
- **IDs** are UUIDs (`gen_random_uuid()`).
- **Finalized payroll is immutable.** Corrections go through adjustment or reversal entries.
- **Never log** OTPs, passwords, tokens, bank details or full statutory identifiers (PAN, Aadhaar, UAN).
  Add new sensitive keys to `REDACT_PATHS` in `apps/api/src/core/logger.js`.
- **No real patient or employee data** in development, tests, fixtures, screenshots or demos.
- **Notifications** (SMS/WhatsApp) never include medical details by default. Use generic text and a secure link.
- **A phone number is a contact channel, not a patient identity.** Never auto-merge patients based on
  phone or name alone.
- **WhatsApp creates patient profiles only through its registration flow** (privacy notice first,
  family members pending staff check; see ADR 0010). It never creates one from a booking message.
- **Integrations go through adapters** (`apps/api/src/integrations/<kind>/`) so vendors can be swapped.

## Code conventions

- JavaScript with ES modules throughout, Node 22. Format with Prettier and lint with ESLint (flat config).
- API modules follow `apps/api/src/README.md`: routes → service → repository. Business logic
  lives in services and SQL lives in repositories.
- Validate every request with zod at the route boundary.
- Throw `AppError(status, CODE, message)` for expected failures. The error middleware renders the envelope.
- Web code is organized by feature (`src/features/<feature>`) and fetches data with TanStack Query
  through `src/lib/api-client.js`.

## Useful commands

```bash
make up          # PostgreSQL + Redis
make migrate     # apply migrations
make dev         # API :4000 + web :5173
make test        # all tests
make lint        # eslint + prettier check
```
