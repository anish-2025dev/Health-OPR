# Release process (staging → production)

How a change reaches real hospitals, and how to undo it. Set-up: `docs/deployment/staging.md`.

## 1. Every change

1. Work on a feature branch; open a pull request into **`qa`**. CI runs every check (lint, unit,
   screen, integration and browser tests, security scans, deploy-kit and staging-kit rehearsals).
2. Merge into `qa` when green. CI runs again and then **deploys to staging** automatically
   (`deploy-staging` job): backup, the exact commit, health check, smoke test from outside.
3. Check the change on `https://staging.<your-domain>` (fictional data, STAGING banner).

## 2. Releasing

1. Open a pull request **`qa` → `main`**. The owner reviews and merges it. CI runs on `main`.
2. Create a **release tag** on that `main` commit: GitHub → Releases → _Draft a new release_ →
   _Choose a tag_ → type `vYYYY.MM.DD` (add `-2`, `-3` for more than one a day) → target `main` →
   write what changed → _Publish release_.
3. GitHub → Actions → **Deploy to production** → _Run workflow_: enter the tag, and the tag again to
   confirm. Only people in `PRODUCTION_DEPLOYERS` can deploy, and only a tag on `main` whose CI passed.
4. The workflow, on the production server: takes a **backup**, checks out the tag, builds images
   tagged with the commit, applies new migrations, starts, waits for the health check. Then it runs the
   smoke test from outside. You get a Telegram message either way.

Deploy at a quiet time (for example after clinic hours). A deploy restarts the API for a few seconds.

## 3. When something goes wrong

| Situation                                       | What happens / what to do                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New release not healthy, **no database change** | `update.sh` rolls back to the previous release by itself and alerts. Nothing to do but fix the bug.                                                                                                                                                                                                          |
| Smoke test fails after deploy                   | The workflow runs `rollback.sh` (code only) and alerts.                                                                                                                                                                                                                                                      |
| Release **changed the database** and is broken  | Not rolled back automatically (old code cannot run on the newer database). Prefer **fixing forward** with a new release. If that is not possible: `sudo scripts/rollback.sh --with-database-restore` restores the backup taken just before the deploy (**every change since then is lost**: owner decision). |
| Need an older release                           | `sudo scripts/rollback.sh --to <commit>` (releases: `deploy/oracle/state/releases.log`).                                                                                                                                                                                                                     |
| Database lost or corrupted                      | `sudo scripts/restore.sh --yes-replace-live-database <file.dump>`. It takes a safety backup first. Off-server copies must be decrypted on your own computer first (Oracle guide §7).                                                                                                                         |
| Site down / alerts                              | `docs/operations/runbook.md` → Incidents. `state/health.txt` on the server lists the last health check's problems.                                                                                                                                                                                           |

## 4. Rules

- Production runs only tagged commits on `main` that passed CI; staging only `qa`.
- Never copy production data to staging, and never point staging at production buckets or providers.
- Migrations must be backward compatible where possible (add first, remove in a later release), so a
  code-only rollback stays possible.
- Every deploy, rollback and restore is logged in `deploy/oracle/state/releases.log` on the server
  and alerted on Telegram.
