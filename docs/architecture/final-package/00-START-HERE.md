# Suntek / Health-OPR — final architecture package

Prepared 30 November 2026 against `main` `f4c738e` of `anish-2025dev/Health-OPR`. Nothing in the repository, its branches or deployments was changed; `demo2` was only read.

## The decision in one paragraph

**Evolve the existing project; do not start a new one.** `main` already holds 32 migrations (73 tables), ~250 API routes with owner-approved payroll, statutory, consent and booking rules, 108 test files (~18.8k lines), a full CI/security pipeline and an Oracle deployment kit. A new project would spend months re-reaching that point before adding anything. The target architecture (hybrid modular monolith: platform, identity, HRS and OPR as enforced modules with their own schemas; worker + PostgreSQL outbox; global identity with memberships; per-product processes only when evidence requires) is reached inside the current repository, phase by phase, with the existing tests as the safety net and the missing test layers added first.

## Reading order

1. `01-final-blueprint/Suntek-Final-Architecture-Blueprint.pdf` (13 pages) — decision, reconciliation of the three reviews, verified defects, final architecture, roadmap, testing, owner decisions.
2. `04-backlog/backlog.md` — what to do, in order. Phase 0a defects are verified in code.
3. `06-agent-prompts/` — paste these into your coding agent, one phase per session.
4. `05-adr/` — decisions to approve and copy into `docs/adr/`.
5. `03-detailed-reference/` — the 48-page detailed specification (architecture, folder tree, contracts, identity model) when you need depth.
6. `02-review-reconciliation/` — where every claim from the three AI reviews ended up.

## First two weeks

1. Answer owner decisions Q-3 (branch payroll visibility) and Q-12 (payroll adviser worked examples) — they unblock Phase 0a.
2. Copy `07-starter-kit/tests/regression/branch-scope-payroll.test.js` and `invite-token-logging.test.js` into `apps/api/tests/integration/`; they should fail on today's `main`.
3. Run `06-agent-prompts/01-phase-0a-verified-defects.md`, then `02-phase-0b-port-demo2.md`.
4. Turn on branch protection (`QA gate` required on `main` and `qa`).

## Honest limits

- No tests were executed while preparing this package (no package install or database here). CI status quoted for `main` comes from GitHub Actions.
- Starter-kit files are proposals; review and run them before merging.
- Infrastructure facts (Oracle VMs, DNS, buckets) were not visible and are marked as assumptions.
- Review C2 (`Current Architecture (Demo 2).pdf`) was written without code access and was not used for decisions.

## Folder map

| Folder | Contents |
|---|---|
| `01-final-blueprint/` | Final blueprint: PDF, DOCX (editable, with table of contents), Markdown |
| `02-review-reconciliation/` | `claim-verification.csv` (V-01..V-22), `finding-id-mapping.csv` (A/B/C finding → final risk) |
| `03-detailed-reference/` | Detailed specification PDF/DOCX/MD and the detailed roadmap extract |
| `04-backlog/` | `backlog.csv` (importable) and `backlog.md` |
| `05-adr/` | ADR 0012–0023 in the repository's format |
| `06-agent-prompts/` | How-to + prompts for Phases 0a, 0b, 1, 2, 3–4, 5–6 |
| `07-starter-kit/` | Regression tests, boundary rules, event schemas, outbox/queue migration draft, k6 load tests, CI jobs |
| `08-diagrams/` | D01–D11 (SVG, PNG, Mermaid source) |
| `09-source-reviews/` | The three reviews exactly as received |
