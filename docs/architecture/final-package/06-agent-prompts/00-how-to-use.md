# Using AI coding agents on this roadmap

1. Run **one phase (or one backlog item group) per agent session**. Never several phases at once (`AGENTS.md` workflow rule 1).
2. Paste the shared preamble below, then the phase prompt.
3. The agent must first return a **plan listing files to change** and wait for your approval (`AGENTS.md` rule 2).
4. The agent works on a feature branch and opens a PR into `qa`. You review and merge. Release to `main` with the existing release process.
5. `demo2` is never touched by any prompt here.

## Shared preamble (paste first, every time)

```text
You are working on github.com/anish-2025dev/Health-OPR. Read docs/PROJECT_CONTEXT.md and AGENTS.md first and follow every hard rule in AGENTS.md
(tenant isolation with withTenant + explicit organization_id filters, RLS forced in every new tenant table migration, zod at route boundaries,
AppError for expected failures, money as numeric/BigInt paise, timestamptz, UUIDs, idempotency keys, never log secrets/OTPs/tokens/identifiers,
no hardcoded statutory values, no real personal data).
The architecture target and decisions are in the final blueprint (01-final-blueprint) and the ADRs (05-adr). The backlog item IDs below come from 04-backlog/backlog.csv.
Rules for this session:
- Branch from qa (or main if I say so). Never touch branch demo2. Never force-push. No destructive git commands.
- Before changing code, reply with a short plan: files to create/change, migrations, tests, risks. Wait for my approval.
- For every defect: write the failing test first, show it failing, then fix.
- Every schema change is a NEW Knex migration (never edit existing ones), expand/contract only, with lock_timeout set.
- Before declaring done, run and pass: npm run lint && npm run format:check && npm test && npm run build && npm run test:integration --workspace apps/api
  (and npm run e2e if web flows changed). Report the exact commands and results. Never claim a test passed that you did not run.
- Update README, .env.example, docs/api.md, docs/PROJECT_CONTEXT.md when behaviour, variables or endpoints change.
- Ask me before anything that affects payroll correctness, patient privacy or legal compliance and is not fully specified.
- Open a PR into qa with a description that lists backlog IDs, tests added, and anything not done.
```
