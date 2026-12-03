# Phases 3–4 — module boundaries, then schemas

```text
Phase 3, backlog P3-01. Goal: target layout from the detailed reference §14 without behaviour change.
- Add tools/depcruise.config.cjs from 07-starter-kit (warn mode first), then move modules one per PR, smallest first (device, org-structure, ...), payroll and clinic last.
- Each module: src/api (routes + zod), src/application (use cases, transactions), src/domain (calc/engine), src/infrastructure (repositories taking trx), public.js.
- Break cycles: payroll exposes a period-lock interface used by attendance and leave; passwords move into identity; patients <-> patient-accounts via an interface.
- Split analytics per product; owner dashboard composes both.
- Canonical prefixes /api/v1/hrs and /api/v1/opr with root aliases returning a Deprecation header for one release.
Existing tests must pass unchanged (only import paths may change). Switch boundary lint to error mode at the end.

Phase 4, backlog P4-01, only after Phase 3 is merged:
- New migrations create schemas platform, identity, hrs, opr, messaging and roles; set search_path so unqualified queries keep working; move tables with
  ALTER TABLE ... SET SCHEMA using lock_timeout and retries; then qualify names in repositories; then narrow grants.
- Replace the doctors -> departments foreign key according to owner decision Q-6 (ask me).
- pgTAP: each role touches only its schema; RLS still forced everywhere; migrations up/down/up identical (existing test).
```
