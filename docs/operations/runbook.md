# Operations runbook

Releases, rollback and restore: [`release-process.md`](release-process.md). Staging server:
[`../deployment/staging.md`](../deployment/staging.md).

How to run HealthOS day to day once it is deployed on the Oracle Cloud VMs
([deployment guide](../deployment/oracle-cloud.md)). Commands run on the server in
`/opt/healthos/deploy/oracle`.

## Monitoring

| What                             | How                                                                                                                                                                                   | Alert when                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| API alive                        | Docker health check on the `api` container (restarted on failure) and `scripts/health-check.sh` every 15 minutes                                                                      | Telegram / GitHub Monitor issue (`docs/deployment/staging.md`)   |
| API can reach database and Redis | External uptime monitor (for example UptimeRobot or Better Stack) on `GET /api/v1/health/ready` every 1–5 minutes                                                                     | Status is not 200 for 2 checks in a row                          |
| Websites up                      | Uptime monitor on both website URLs                                                                                                                                                   | Not 200                                                          |
| Errors                           | `docker compose logs api` (or `-f` to follow). Search `"level":50` (error) or `"level":60` (fatal). Every response has an `x-request-id`; search the log for it                       | Spikes in errors                                                 |
| SMS / WhatsApp                   | Staff app → **WhatsApp & SMS** → Recent appointment confirmations; API logs warn on send failures                                                                                     | Many `failed` rows                                               |
| Background jobs                  | Logs: alert rule on `"alert":"background_job_failing"` (logged at fatal level after 3 failures in a row, again every 3). `GET /api/v1/health/ready` shows `backgroundJobs: "failing"` | Any alert line; recovery is logged as `background job recovered` |
| Disk / database size             | `scripts/health-check.sh` (disk) and `df -h /`                                                                                                                                        | Near your plan's limit                                           |

Logs never contain passwords, OTPs, tokens, bank details or full identity numbers. Request bodies are
not logged.

## Daily and weekly checks (pilot)

- **Daily:** both websites open; `health/ready` is OK; at reception, the queue updates. Glance at the
  error count in the logs.
- **Weekly:** check notification outcomes (WhatsApp & SMS page); review the **Audit log** for unusual
  actions (role changes, payroll approvals, merges); check disk space and the latest backup (`state/health.txt`).
- **Monthly:** run the restore drill below; review user accounts and remove anyone who has left.

## Backups and restore

### Oracle VM (final deployment)

Backups run nightly at 02:15 IST (`healthos-backup.timer`) and the restore drill runs on the 1st of
each month (`healthos-restore-drill.timer`); both are set up in `docs/deployment/oracle-cloud.md` §7.

- **Monthly:** `sudo tail -n 3 /var/backups/healthos/restore-drill.log` must show
  `restore drill PASSED` for this month. A `FAILED` line, or none, is an incident: run
  `sudo /opt/healthos/deploy/oracle/scripts/restore-drill.sh` by hand and read its output.
- **Twice a year:** restore from the encrypted **off-server** copy (guide §7), which also proves the
  `age` private key still works.
- Record each drill (date, backup file, tables, rows, result) in your ops log (R-8).

**Real restore on the VM** (owner approval; the live database is replaced):

1. `cd /opt/healthos/deploy/oracle && docker compose stop web api` (users see the site as down).
2. Pick the backup from just before the problem and run the drill on it first
   (`sudo scripts/restore-drill.sh /path/file.dump`).
3. Restore into the live database:
   `docker compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --exit-on-error' < /path/file.dump`
4. `docker compose up -d --wait`, then check `health/ready` and sign in.
5. Record what happened, and tell affected hospitals if data was lost (see incidents below).

## Incidents

| Symptom                                          | First checks                                                                                                                                                         | Fix                                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Websites load but nothing works                  | `health/ready`. If `postgres` fails: `docker compose ps db` and `docker compose logs --tail 100 db`                                                                  | Restart it (`docker compose up -d db`); check disk space                                        |
| `redis` fails in `health/ready`                  | `docker compose ps redis`, `docker compose logs redis`                                                                                                               | Restart it. Rate limits fail open (logins still work, with database lockouts)                   |
| Employees: "SMS isn't set up yet"                | `MSG91_*` variables on the API                                                                                                                                       | Set them (deployment guide Part 5)                                                              |
| SMS codes not arriving                           | MSG91 dashboard delivery reports; DLT template status                                                                                                                | Fix the template or sender ID in MSG91                                                          |
| WhatsApp messages get no reply                   | Meta app → Webhooks shows failures? API logs "INVALID_SIGNATURE" means a wrong `WHATSAPP_APP_SECRET`. Is the hospital's Phone number ID saved in **WhatsApp & SMS**? | Correct the setting. Missed messages are retried every minute once processing works             |
| "Mark attendance" fails for everyone at a branch | Branch location and radius (Branches page); indoor GPS accuracy                                                                                                      | Correct the location or raise the radius (for example to 30–50 m)                               |
| Deploy failed during build (migration)           | `docker compose logs migrate`; `state/releases.log`                                                                                                                  | `update.sh` rolls back by itself unless the release changed the database (`release-process.md`) |

**Oracle VMs (staging and production): alerts from the health check or the Monitor workflow**

| Alert says                                | First checks (on the server, in `/opt/healthos/deploy/oracle`)                        | Fix                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| site not answering / container unhealthy  | `cat state/health.txt`, `docker compose ps`, `docker compose logs --tail 100 api`     | `docker compose up -d`; if a deploy just happened: `sudo scripts/rollback.sh`                                                          |
| certificate expires soon / no certificate | `docker compose logs web` (Let's Encrypt errors); do both DNS names still point here? | Fix DNS, then `docker compose restart web`                                                                                             |
| disk below the limit                      | `df -h /`, `docker system df`, `du -sh /var/backups/healthos`                         | `docker image prune -a` (keeps the running release), lower `BACKUP_KEEP_LOCAL_DAYS`                                                    |
| newest backup too old / backup job FAILED | `journalctl -u healthos-backup --since yesterday`                                     | Fix the cause (disk, bucket keys), then `sudo scripts/backup.sh`                                                                       |
| restore drill FAILED                      | `tail BACKUP_DIR/restore-drill.log`, `journalctl -u healthos-restore-drill`           | Treat backups as broken until a drill passes again: take a fresh backup and drill it                                                   |
| deploy FAILED and changed the database    | `state/releases.log`, the workflow run's log                                          | Fix forward with a new release; or `sudo scripts/rollback.sh --with-database-restore` (owner decision: loses changes since the deploy) |

Details of every script: `docs/operations/release-process.md`.

**Suspected data exposure or security incident:**

1. Contain the issue. Disable affected user accounts (Users & roles), suspend the API if needed, and
   rotate exposed keys (below).
2. Preserve evidence: export the relevant audit log entries and the API logs (`docker compose logs api`; note the request IDs).
3. Assess which hospitals, patients or employees are affected, using the audit log.
4. Notify the affected hospitals. Follow your legal adviser's guidance on notifying the Data Protection
   Board and affected people within the legal timelines.
5. Fix the issue, add a test that would have caught it, and write a short post-incident note.

## Rotating secrets

| Secret                                          | Where                                                                                                  | Effect of rotating                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `APP_SECRET_KEY`                                | `.env` on the server: new value (`openssl rand -hex 32`), then `docker compose up -d`                  | Everyone (staff, employees, patients) must sign in again; open OTP codes stop working |
| Database password                               | `ALTER ROLE healthos_app PASSWORD '…'` in the `db` container, then `.env`, then `docker compose up -d` | API restarts with the new password                                                    |
| `MSG91_AUTH_KEY`                                | MSG91 → regenerate, then `.env`                                                                        | None                                                                                  |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_APP_SECRET` | Meta → regenerate, then `.env`                                                                         | None if updated together                                                              |
| `WHATSAPP_VERIFY_TOKEN`                         | `.env` → new value, then re-verify the webhook in Meta                                                 | None                                                                                  |

Rotate immediately if a secret may have leaked, and at least yearly otherwise.

## Hospitals and people

- **Add a hospital:** platform console (`/platform`) → onboard. Fallback on the server:
  `docker compose exec -w /repo/apps/api api node scripts/create-organization.js --name … --slug … --owner-email … --owner-name …`.
- **Staff member leaves:** Users & roles → disable the account (this ends their sessions immediately).
- **Employee leaves:** Employees → set status "Exited" with the exit date. Their mobile sign-in is
  disabled. Run their final payroll as usual.
- **Patient asks for their data, a correction or erasure:** reception records it on the patient profile
  (Privacy request). An admin handles it under **Patient privacy → Privacy requests** and records the
  outcome. Erasure of records that must be kept for legal or medical reasons needs your legal
  adviser's guidance; mark such requests "rejected" with the reason.
- **Duplicate patients:** Patient privacy → Duplicate review. Merging keeps one record and marks the
  other as merged; nothing is deleted.

## Deploying a new version

Releases are exact commits: `scripts/update.sh --ref <tag or commit>` takes a backup, builds images
tagged with the commit, lets `migrate` apply new migrations before the API starts, waits for both
sites to be healthy over HTTPS and rolls back by itself if they are not (unless the release changed the
database). Staging deploys from `qa` automatically; production by hand from a release tag on `main`.
Details: [`release-process.md`](release-process.md).

## Health Probes Reference

| Probe Endpoint         | Expected Status | Target Component                   | Failure Action                                 |
| ---------------------- | --------------- | ---------------------------------- | ---------------------------------------------- |
| `/healthz`             | 200 OK          | Process liveness                   | Restart container / pod                        |
| `/api/v1/health`       | 200 OK          | API router responsiveness          | Restart container / pod                        |
| `/api/v1/health/live`  | 200 OK          | K8s / cloud orchestrator probe     | Restart container / pod                        |
| `/api/v1/health/ready` | 200 OK          | PostgreSQL 17 & Redis connectivity | Alert oncall; traffic redirected if multi-node |

## Incident Triage & Correlation Tracking

- **Distributed Tracing:** Every incoming request receives an `X-Correlation-ID` and `X-Request-ID`. Both IDs are returned in response headers and logged with every structured Pino log entry.
- **Client Error Envelope:** When an unexpected error occurs, the client receives `{ error: { code, message, product, correlationId, requestId } }`. Use the `correlationId` to search the logs on the server:
  ```bash
  docker compose logs api | grep '"correlationId":"<id>"'
  ```
- **Data Redaction:** Passwords, OTP tokens, refresh cookies, bank details, device fingerprints, and government IDs (Aadhaar, PAN, UAN) are scrubbed before reaching logs.

## Rolling back

- **Code (API and websites together):** `scripts/rollback.sh` returns to the previous release; it
  refuses when the newer release changed the database. `scripts/rollback.sh --with-database-restore`
  also restores the backup taken before that release. Details: [`release-process.md`](release-process.md).
- **Database:**
  - Forward-fix policy: in production, prefer a new migration that fixes the issue.
  - Disaster recovery: `scripts/restore.sh <backup file>` (it takes a safety backup of the live
    database first). See "Backups and restore" above.
- **Approved payroll** can't be changed by design. Corrections go into the next run as adjustments.

## Useful commands (on the server, in `/opt/healthos/deploy/oracle`)

```bash
docker compose exec -w /repo/apps/api api node scripts/create-organization.js --name "…" --slug … --owner-email … --owner-name "…"
```

```bash
docker compose logs -f api
```

```bash
sudo scripts/backup.sh && sudo scripts/health-check.sh
```

Migrations run automatically (the `migrate` service) on every start and release; never run them by hand
against production.
