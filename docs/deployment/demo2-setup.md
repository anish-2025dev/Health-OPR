# Setting up the client demo (branch `demo2`)

> **2026-12-07 (owner): `demo2` is a frozen reference.** The client demo is now branch
> `demo_for_oracle` on an Oracle Cloud VM ([demo-for-oracle.md](demo-for-oracle.md)), and all new
> demo work goes there by pull request. `demo2` and its Render service are kept as they are and are
> not updated unless the owner asks. Where this guide says "pull request into `demo2`", that now
> applies to `demo_for_oracle` only.

The client demo is a separate copy of HealthOS for showing every feature to prospective clients. It
runs on **free plans**, uses its **own database**, contains only **fictional** data, needs **no SMS or
WhatsApp account**, and **resets itself every night at 03:00 IST**. The branch `demo2` is never merged
into `main`; real hospitals never use it. Logins and a guided tour: [DEMO.md](../../DEMO.md).

What runs where:

| Part                                                                                   | Service                                   | Plan |
| -------------------------------------------------------------------------------------- | ----------------------------------------- | ---- |
| API + staff app (`/`) + platform console (`/platform`) + patient website (`/patient/`) | Render `healthos-demo2-api` (one service) | Free |
| Database                                                                               | Neon project of its own                   | Free |

**One service, one address (since 2026-11-23).** Earlier the demo had three services and the web
sites forwarded `/api` to the API's address, hardcoded in `render.yaml`. When the services were
re-created, Render gave them a new suffix, the forwarding pointed at a deleted service, and every
sign-in failed ("Not Found" / "Something went wrong"). Now the API serves both websites itself
(`apps/api/src/demo/websites.js`, `DEMO_SERVE_WEB=true`) and reads its own address from Render
(`RENDER_EXTERNAL_URL`), so no address is typed in or hardcoded anywhere.

Check Render's and Neon's current free-plan limits when you set this up; they change. Nothing here
needs a paid plan.

## 1. Database (Neon, about 5 minutes)

1. In Neon, create a **new project** just for the demo (for example `healthos-demo2`), region
   **AWS Asia Pacific (Singapore)**. Never reuse the database of a real deployment.
2. Open the **SQL Editor** and run (choose your own long random password):

   ```sql
   CREATE DATABASE healthos_demo;
   CREATE ROLE healthos_app WITH LOGIN PASSWORD 'replace-with-a-long-random-password' NOBYPASSRLS;
   ALTER DATABASE healthos_demo OWNER TO healthos_app;
   ```

   Then switch the SQL Editor to the `healthos_demo` database and run:

   ```sql
   ALTER SCHEMA public OWNER TO healthos_app;
   ```

   The API refuses to run as a superuser or a role that bypasses row-level security, and the nightly
   reset needs `healthos_app` to own the `public` schema.

3. Click **Connect**, choose role `healthos_app` and database `healthos_demo`, and copy **two**
   connection strings: the **pooled** one (host contains `-pooler`) and the **direct** one. Both must
   end with `?sslmode=require`.

## 2. Render (about 10 minutes)

1. Render → **New → Blueprint**, pick this repository and the branch **`demo2`**. Render reads
   `render.yaml` from that branch and proposes the one service above (no Key Value: Render allows
   only one free Key Value per account, so the demo keeps its rate limits in memory).
2. Fill in the variables Render asks for:

   | Variable                 | Value                                                                     |
   | ------------------------ | ------------------------------------------------------------------------- |
   | `DATABASE_URL`           | Neon **pooled** connection string (role `healthos_app`)                   |
   | `DATABASE_MIGRATION_URL` | Neon **direct** connection string (same role)                             |
   | `DEMO_DATABASE_NAME`     | `healthos_demo` (must match the database name exactly)                    |
   | `DEMO_PASSWORD`          | The password for every demo login, 12+ characters. You give it to clients |

   No website addresses: the service knows its own.

3. Click **Apply**. The first deploy installs and creates the tables; when the server starts it loads
   the demo hospital `sunrise` (a few minutes; the site answers "being refreshed" meanwhile).
4. Open the service's address (shown at the top of `healthos-demo2-api` in Render) and sign in as
   `owner@sunrise.test` with your `DEMO_PASSWORD`. Platform console: `/platform`. Patient website:
   `/patient/`.

**Moving from the old three-service demo:** sync the Blueprint (or let the next push deploy). The
API keeps its variables. Then delete the old static sites `healthos-demo2-web…` and
`healthos-demo2-patient…` in Render; they are no longer used. Old `FRONTEND_URL`,
`PATIENT_SITE_URL` and `VITE_PATIENT_SITE_URL` values are ignored and can be deleted.

Every push to `demo2` deploys automatically after GitHub CI passes.

## How the nightly reset works

`apps/api/src/demo/daily-reset.js` runs when the API starts and every 15 minutes while it is awake.
If the demo data was created before the last 03:00 IST, it deletes everything in the demo database,
re-creates the tables and loads fresh fictional data (about 10 seconds). The free server sleeps when
idle, so the reset usually happens when the first visitor of the day wakes it up.

It **refuses** (and logs `demo reset REFUSED`) unless all of these hold, so it can never delete real
data:

- `DEMO_RESET_DAILY=true` and `DEMO_HOSPITAL_CODE` is set;
- `DEMO_DATABASE_NAME` equals the name of the connected database;
- the database is empty, or holds the demo hospital plus only hospitals created after it.

**Changing the hospital code.** Set `DEMO_HOSPITAL_CODE` and `VITE_DEMO_HOSPITAL_CODE` to the new
code and deploy. At startup the reset finds the hospital the seed created under the old code (from
its `seed.completed` record, or `demo.seed_completed` from before 2026-12-03) and reloads everything under the new code; the same safety rules
apply. On 2026-12-03 the code changed from `demo2` to `sunrise` (logins `@sunrise.test`).

If a seed stops part-way (for example the server restarted mid-seed), the demo has no
`seed.completed` record in `platform_audit_logs`, and the next check (at startup or within 15
minutes) wipes and seeds again instead of waiting for the next night. The platform-console logins
are created first, before any hospital data, so a failed seed can no longer leave `/platform`
returning 401 while hospital logins work. (Until 2026-11-23 the seed failed every Friday: a leave
request landed on a Sunday, the seed stopped before the platform logins were created, and the reset
did not retry.)

**What gets loaded:** `apps/api/scripts/seed-demo.js` (the demo hospital, its people and history)
and `apps/api/scripts/demo-seed-more.js` (every other scenario, more hospitals, and a count per
module with demo minimums). Run it locally on an empty database with
`npm run seed:demo -- --slug sunrise`. It is idempotent per hospital code: it refuses to run when the
code already exists, so running it twice never duplicates data. CI job `demo-seed` runs it for every
day of the week with no Redis and no SMS/WhatsApp keys.

While the reset is on, the shared logins are protected (`apps/api/src/demo/protection.js`): the
demo hospital's staff logins and the `@sunrise.test` console logins cannot change their password and
are never locked by wrong passwords, their roles and status cannot be changed, and the console cannot
suspend, reactivate, re-plan, change the SMS fallback of, or create owner links for the demo
hospital (`403 DEMO_PROTECTED`). Hospitals created by visitors are not affected.

To switch the reset off, set `DEMO_RESET_DAILY` to `false` on the API (this also lifts the
protection).

CI job **Demo deploy rehearsal (as on Render)** runs render.yaml's build and start commands with its
settings (and the old code `demo2`, which must load `sunrise`) against a fresh TLS database, then
`apps/api/scripts/demo-rehearsal-check.js` and `demo:check-pages`. A blueprint test fails when a
render.yaml value is missing from that job.

## Keeping the demo up to date with `main`

Since 2026-12-07 `demo2` is frozen: fixes and new work go into `demo_for_oracle` instead. **Never
merge `main` into a demo branch** (owner, 2026-12-06): it would delete the Render and demo files. A
fix from `main` is cherry-picked onto a feature branch and comes in through a pull request into
`demo_for_oracle`:

```bash
git checkout -b feature/port-<topic> origin/demo_for_oracle
git cherry-pick -x <commit on main>
git push origin feature/port-<topic>   # then open a pull request into demo_for_oracle
```

**Never open a pull request from a demo branch into `main`.** `main` is the product (final deployment on
Oracle Cloud) and must never contain the demo setup. On 2026-11-23 PR #32 merged `demo2` into `main`
by mistake and was reverted by PR #33 (`f7c0370`). What to port the other way is listed in
`CHANGES-FOR-MAIN.md`.

The demo-only changes are small and live in: `render.yaml`, `DEMO.md`, this guide,
`apps/api/src/demo/`, the `DEMO_*` settings in `apps/api/src/config/env.js` and `core/demo.js`,
`apps/web/src/lib/demo.js`, `apps/web/src/components/DemoPanel.jsx` and the CI trigger for `demo2`.
