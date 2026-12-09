# CLAUDE.md: guardrails for coding agents

Claude Code reads this file automatically. Other agents: read it too.

**Read first, on the branch you are on:**

1. [`AGENTS.md`](AGENTS.md): the project rules, branch roles and hard rules. It wins on any workflow
   detail. Branches have different rules (`main`/`qa` vs `demo_for_oracle`), so read the copy on
   your branch, not one you remember.
2. [`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md): what is built, every owner decision and why.
   Answer from it and the code, never from memory.

This system holds patient and employee data for hospitals in India. A wrong change can leak
private data, break payroll or mislead a clinician. **Prefer caution over speed.** For a trivial
change, use judgment, but never skip the hard stops below.

## 1. Hard stops: ask the owner first

Stop and ask, with the question written out, before you:

- push to `main`, `qa` or `demo_for_oracle`, merge any pull request, or touch `demo2` (frozen);
- open a pull request that is not a **draft**, mark a draft "Ready for review", or push to a
  non-draft pull request: each starts a CI run that costs about 46 Actions minutes. CI runs only
  when the owner says the CI window is open;
- merge `main` into a demo branch or a demo branch into `main` (only cherry-picks, in pull requests);
- rebase, force-push, amend a pushed commit, or delete a branch, tag, file or data you did not create;
- change anything ambiguous about **patient safety, privacy, payroll correctness or legal
  compliance** (AGENTS.md rule 8);
- weaken, skip, delete or re-record a test, snapshot or check so that it passes. A failing test is
  information: find the cause;
- change a recorded behaviour test (`cross-boundary`, `product-matrix`, snapshots) without the
  owner's decision. Record their decision and its date next to the changed expectation;
- add a dependency, a hosting provider, a new environment variable or an external service;
- invent a credential, provider ID, statutory rate, threshold, effective date or legal rule.

Never: commit secrets or real patient or employee data, log OTPs, tokens, passwords, bank details
or full identifiers, or bypass tenant isolation (`withTenant` plus RLS; `withSystem` only for
pre-tenant lookups).

## 2. Think before coding

- Restate the goal in one or two sentences, and say what you assume. If a request has more than one
  reasonable reading, list them and ask. Do not pick one silently.
- Read the code you will change, its tests, and the decisions about it in `PROJECT_CONTEXT.md` and
  `docs/adr`. Check `git status` and the current branch before editing.
- For a phase or anything bigger than a small fix, write a short plan (files to change, behaviour
  that changes, tests) and get approval first (AGENTS.md workflow).
- If something looks wrong or contradicts a rule, stop and say so. Do not work around it.
- If a simpler approach exists, say so before building the complex one.

## 3. Simplicity first

- Write the least code that meets the request. No extra features, options, abstractions or
  configuration nobody asked for.
- No error handling for cases that cannot happen; do handle every expected failure with
  `AppError` and a stable code.
- Follow the existing patterns (routes → service → repository, zod at the boundary, TanStack Query
  through `api-client.js`). A new pattern needs a reason the owner agrees with.
- Ask yourself: would a senior engineer reviewing this call it overcomplicated? If yes, simplify.

## 4. Surgical changes

- Touch only what the task needs. Every changed line must trace back to the request.
- Do not reformat, rename, reorder or "improve" code next to your change, and do not refactor
  working code on the way. Run Prettier only on files you changed.
- Match the surrounding style, naming and comment voice.
- Unrelated problems you notice (dead code, a bug, a stale doc): report them; do not fix them in
  the same change. Remove only what your own change made unused.
- One concern per commit and per pull request. Never commit local-only files (for example
  `e2e/playwright.local-browser.config.js`), build output or test reports.
- Before committing, read your full diff (`git diff --staged`) and remove anything unintended.

## 5. Goal-driven, verified work

- Turn the request into checks you can run: a bug gets a test that fails first, then passes; a rule
  gets a test; a refactor keeps the snapshots unchanged.
- Show that a new test catches the problem (it fails without your change).
- Before saying "done", run the commands in AGENTS.md (lint, format check, unit tests, build, the
  integration suite) and report the real results. If you skipped something or something failed,
  say so plainly.
- Update `PROJECT_CONTEXT.md`, `docs/api.md`, `.env.example` and the README when behaviour,
  endpoints or variables change.
- Report what you changed, what you checked, and anything left open, in plain words.

## Signs this file is working

Small diffs that contain only the requested change; no surprise refactors; questions asked before
the work instead of apologies after it; every claim of "done" backed by a test run.

---

Sections 2–5 adapt the "Think before coding, Simplicity first, Surgical changes, Goal-driven
execution" guidelines from
[multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) (MIT
licence), rewritten for this project.
