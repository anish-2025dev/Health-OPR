# Starter kit (proposed, NOT executed)

These files are starting points for the roadmap phases. They were written against `main` `f4c738e` but **none of them has been run**
(no package install or database was available). Review each one, adapt it, and run the full checks from `AGENTS.md` before merging.

| File | Phase | Where it goes in the repo |
|---|---|---|
| `tests/regression/branch-scope-payroll.test.js` | 0a (V-01, V-02, V-03) | `apps/api/tests/integration/` — expected to FAIL on `main` today |
| `tests/regression/invite-token-logging.test.js` | 0a (V-04) | `apps/api/tests/integration/` — expected to FAIL today |
| `tests/regression/leave-decide-race.test.js` | 0a (V-06) | `apps/api/tests/integration/` — skeleton to complete |
| `tools/depcruise.config.cjs` | 3 (warn mode can start now) | repo root `tools/`; needs `dependency-cruiser` dev dependency |
| `contracts/events/*.json` | 2 | `packages/contracts/events/` (or `docs/contracts/events/` before Phase 3) |
| `migrations/messaging-schema.draft.js` | 2 | new file in `apps/api/src/db/migrations/` with the next timestamp |
| `tests/load/*.js` | 2 | `tests/load/` — run with k6 against staging only |
| `ci/qa-additions.yml` | 2–3 | jobs to merge into `.github/workflows/qa.yml` |
