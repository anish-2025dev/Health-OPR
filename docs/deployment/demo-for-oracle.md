# The client demo on one Oracle Cloud VM (branch `demo_for_oracle`)

**Demo only, never `main`.** **Branch `demo_for_oracle` is the client demo** (owner, 2026-12-07):
the demo shown to clients, and the branch that receives all new demo work. It is everything on
`demo2` plus the files in [`deploy/oracle/demo`](../../deploy/oracle/demo). It runs **the same demo** as `demo2` did on Render
([demo2-setup.md](demo2-setup.md)): the seeded Sunrise Hospital, the same logins
([DEMO.md](../../DEMO.md)), the nightly reset at 03:00 IST, the shared-login protection, sign-in
codes on screen, and no SMS or WhatsApp. The difference is where it runs: one Oracle Cloud VM with
**its own PostgreSQL database** on the same server, instead of Render + Neon.

`demo2` on Render is a **frozen reference**: it is not changed by any of this, keeps working as it
is, and is no longer updated unless the owner asks. Render deploys only `demo2`.

| Branch            | Role (owner, 2026-12-07)                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `demo_for_oracle` | The client demo; new demo work goes here by pull request                                      |
| `demo2`           | Frozen reference on Render; not updated unless the owner asks                                 |
| `main`            | The product; product changes reach it from here only through `CHANGES-FOR-MAIN.md` (via `qa`) |

```text
Internet ──443──▶ caddy (HTTPS for DEMO_DOMAIN) ──▶ api :4000
                                                    ├─ /api/v1/...      the API
                                                    ├─ /                staff & employee app
                                                    ├─ /platform        platform console
                                                    └─ /patient/        patient website
api ──TLS──▶ db (PostgreSQL 17, demo database only)      api ──▶ redis (rate limits)
migrate: one-shot, migrations + bootstrap before api starts (render.yaml's build command)
```

| Render (`demo2`)                                       | Oracle VM (`demo_for_oracle`)                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------- |
| `render.yaml` build command (both websites + API)      | `deploy/oracle/demo/api.Dockerfile` (the same builds, same `VITE_*`) |
| Environment from `render.yaml`                         | `x-api-env` in `deploy/oracle/demo/docker-compose.yml` (same values) |
| Address from `RENDER_EXTERNAL_URL`                     | `FRONTEND_URL=https://<DEMO_DOMAIN>`                                 |
| Neon database `healthos_demo` (`sslmode=require`)      | `db` container, database `healthos_demo` (`sslmode=verify-full`)     |
| No Redis (rate limits in memory)                       | Redis container (rate limits survive an API restart)                 |
| Free plan sleeps; reset when the first visitor arrives | Never sleeps; reset between 03:00 and 03:15 IST                      |

A blueprint test (`apps/api/tests/deployment-blueprint.test.js`) fails when a variable set in
`render.yaml` is missing from the Oracle demo or has another value. Only two are Render-only:
`NODE_VERSION` (the image pins Node 22) and `DATABASE_MIGRATION_URL` (Neon's direct URL; the VM's
database has one direct connection). CI job **Oracle demo stack (demo_for_oracle)** builds and starts
the whole stack on every push and pull request, then checks the websites, the logins, the headers,
every demo page and the database TLS connection.

**No backups.** The demo holds only fictional data and is wiped and seeded again every night, so
there is nothing to back up. Do not copy the production kit's backup timers to this VM.

## 1. The VM (Oracle console)

1. Compute → Instances → Create:
   - Image: **Ubuntu 24.04** (or 22.04), or **Oracle Linux 9**.
   - Shape: **VM.Standard.A1.Flex** (Ampere, Always Free eligible), **2 OCPU / 12 GB** recommended,
     at least 1 OCPU / 6 GB. The 1 GB `VM.Standard.E2.1.Micro` is too small to build the websites.
     Check Oracle's current Always Free limits; set a small budget alert.
   - Boot volume: 50 GB is enough. Add your SSH public key.
   - Use a VM of its own for the demo, never the production VM.
2. Reserve the public IP (Networking → Reserved public IPs).
3. Networking → the VM's subnet → **Security list** → ingress rules from `0.0.0.0/0`: TCP **80**,
   TCP **443** (UDP 443 optional, HTTP/3). Restrict SSH (22) to your own IP if you can.
4. Open the same ports in the VM's own firewall (Oracle images allow only SSH):

   Ubuntu:

   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

   Oracle Linux:

   ```bash
   sudo firewall-cmd --permanent --add-service=http --add-service=https --add-port=443/udp
   sudo firewall-cmd --reload
   ```

5. Install git, openssl and Docker Engine with the Compose plugin (Docker's own repository:
   <https://docs.docker.com/engine/install/>), then `sudo usermod -aG docker $USER` and sign in again.
   Turn on automatic security updates.

## 2. DNS

Create one **A record** for the demo address (for example `demo.<your-domain>`) pointing at the
VM's public IP. Wait until `dig +short demo.<your-domain>` answers with that IP: Caddy needs it to
obtain the HTTPS certificate at the first start.

## 3. Get the code (branch `demo_for_oracle`)

The repository is private: add a **read-only deploy key** for the VM (GitHub → repository → Settings
→ Deploy keys; generate it on the VM with `ssh-keygen -t ed25519`).

```bash
sudo mkdir -p /opt/healthos-demo && sudo chown "$USER": /opt/healthos-demo
git clone --branch demo_for_oracle git@github.com:anish-2025dev/health-opr.git /opt/healthos-demo
cd /opt/healthos-demo/deploy/oracle/demo
```

## 4. Settings and database certificates

```bash
scripts/init-env.sh demo.<your-domain> you@<your-domain>
```

It asks twice for the **demo password** (the password of every demo login; 12+ characters; letters,
digits and simple symbols) and writes `deploy/oracle/demo/.env` with fresh random secrets
(`APP_SECRET_KEY`, both database passwords), mode 600. For an unattended run, pass the password in
the `DEMO_PASSWORD` environment variable instead (never as an argument). The file stays on the VM:
`.gitignore` excludes it and it is never committed. It never overwrites an existing `.env`.

The database passwords are fixed when the database volume is first created. If you ever make a new
`.env`, also delete the old (fictional) database with `docker compose down -v` before starting, or
migrations fail with `password authentication failed for user "healthos_app"`.

Then the database's TLS certificate (the production kit's script, writing into the demo folder):

```bash
sudo ../scripts/make-db-certs.sh "$PWD/secrets/db-certs"
```

## 5. Start

```bash
docker compose up -d --build
docker compose ps        # db, redis, api healthy; migrate exited 0; caddy running
```

The first build takes several minutes. At the first start the API loads the demo hospital (about
1.5 minutes on a test machine with the six-week HMS data); meanwhile API calls answer "Fresh sample data is being loaded" (503 `DEMO_REFRESHING`).

## 6. Verify

```bash
curl -fsS https://demo.<your-domain>/api/v1/health/ready
# From the repository root, with Node 22 (any machine): websites, demo data, owner and console sign-in
DEMO_PASSWORD='<the demo password>' node apps/api/scripts/demo-rehearsal-check.js --url https://demo.<your-domain>
# Every demo page has data (signs in as every role; runs inside the api container)
docker compose exec api sh -c 'cd apps/api && node scripts/sample-check-pages.js --slug sunrise'
```

Then open `https://demo.<your-domain>/`, sign in as `owner@sunrise.test` with the demo password, and
work through the checklist in section 10.

## 7. Logs

```bash
docker compose logs -f api          # the API (JSON lines; no passwords, codes or tokens)
docker compose logs --since 1h caddy
docker compose logs migrate         # migrations of the last start
```

Logs rotate at 10 MB × 5 files per container. Sign-in codes are shown on screen, never needed from the
logs.

## 8. The nightly reset

The same code as on Render (`apps/api/src/demo/daily-reset.js`): at startup and every 15 minutes
the API checks whether the demo data was created before the last 03:00 IST; if so it drops the demo
database's tables, runs the migrations and seeds Sunrise Hospital again (about 1.5 minutes; API calls
answer 503 `DEMO_REFRESHING` meanwhile, the websites still load). The VM never sleeps, so this happens
between 03:00 and 03:15 IST every night. Look for `demo reset: done` in `docker compose logs api`.

It refuses (`demo reset REFUSED`) unless `DEMO_DATABASE_NAME` equals the connected database
(`POSTGRES_DB`, set together in the compose file) and the database holds only the demo hospital
plus hospitals created by visitors after it. The shared-login protection (`403 DEMO_PROTECTED`) is
on because the reset is on. Claim files are kept on the container's temporary disk and disappear
when the container is recreated.

## 9. Updating

New demo work goes **directly into `demo_for_oracle`** (owner, 2026-12-07): a feature branch from
`demo_for_oracle` and a pull request into `demo_for_oracle`. Keep product commits (`demo2(port):`)
and demo-only commits (`demo2(demo-only):`) apart, and add each commit's row to
[`CHANGES-FOR-MAIN.md`](../../CHANGES-FOR-MAIN.md) in the same pull request. Never merge `main` into
this branch (cherry-pick a fix from `main` in a pull request instead), never merge this branch into
`main`, and do not update `demo2` unless the owner asks. Then on the VM:

```bash
sudo /opt/healthos-demo/deploy/oracle/demo/scripts/update.sh
```

It pulls `demo_for_oracle`, rebuilds, runs migrations (the `migrate` service) and restarts. When the
seed version changed (`DEMO_SEED_VERSION`), the API reloads the demo data at that start instead of
waiting for 03:00 IST.

### Automatic deploy (optional)

Once set up, every merge into `demo_for_oracle` deploys itself: the CI job **Deploy the demo** waits
for every other CI job, runs `update.sh --ref <commit>` on the VM over SSH (exactly the commit CI
checked, never a newer one), then smoke-tests the demo from outside (`scripts/ops/smoke.sh`, retried
for up to 5 minutes while the demo reloads its data). It stays off until `DEMO_SSH_HOST` is set. Do it
from a computer, once:

1. **A deploy user on the VM** that may run only the demo's `update.sh` with sudo, and cannot change
   the code or read `.env`:

   ```bash
   sudo adduser --disabled-password --gecos "" deployer
   sudo mkdir -p /home/deployer/.ssh && sudo chmod 700 /home/deployer/.ssh
   # On your computer: ssh-keygen -t ed25519 -f healthos-demo-deploy -C "github demo deploy"
   # Put the PUBLIC key (healthos-demo-deploy.pub) on the VM:
   sudo nano /home/deployer/.ssh/authorized_keys
   sudo chown -R deployer: /home/deployer/.ssh && sudo chmod 600 /home/deployer/.ssh/authorized_keys
   echo 'deployer ALL=(root) NOPASSWD: /opt/healthos-demo/deploy/oracle/demo/scripts/update.sh' |
     sudo tee /etc/sudoers.d/healthos-demo-deployer && sudo chmod 440 /etc/sudoers.d/healthos-demo-deployer
   sudo visudo -c
   ```

   `/opt/healthos-demo` stays owned by your own user, so `deployer` cannot edit the script it may
   run. Use a key pair of its own, not the staging or production one.

2. **GitHub settings** (Settings → Secrets and variables → Actions):

   | Kind     | Name                   | Value                                                                             |
   | -------- | ---------------------- | --------------------------------------------------------------------------------- |
   | Variable | `DEMO_SSH_HOST`        | the demo VM's public IP (setting this switches the automatic deploy on)           |
   | Variable | `DEMO_URL`             | `https://<DEMO_DOMAIN>`, the demo's address                                       |
   | Secret   | `DEMO_SSH_KEY`         | the **private** demo deploy key                                                   |
   | Secret   | `DEMO_SSH_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <demo VM IP>` (check the fingerprint on the VM) |

   Optional: `DEMO_SSH_USER` (default `deployer`) and `DEMO_DEPLOY_PATH` (default
   `/opt/healthos-demo`). A failed deploy sends a Telegram alert when `TELEGRAM_BOT_TOKEN` and
   `TELEGRAM_CHAT_ID` are set (the same secrets as staging).

3. **The VM's network rules** must allow SSH (port 22) from GitHub's runners, whose addresses change.
   If SSH is limited to your own address, the deploy cannot connect; keep key-only SSH (no passwords).

Whoever can merge into `demo_for_oracle` can then change what runs on the VM, as with `qa` and
staging. The VM holds only fictional data.

## 10. Regression checklist (before sending clients to the Oracle demo)

Run on the Oracle address, with the logins in [DEMO.md](../../DEMO.md). Compare with the Render demo
where unsure.

- [ ] `https://` opens with a valid certificate; `http://` redirects to `https://`.
- [ ] `demo-rehearsal-check.js` and `sample-check-pages.js` pass (section 6).
- [ ] Browser console shows no Content-Security-Policy errors on `/`, `/platform` and `/patient/`.
- [ ] **Quick sign-in** box: owner, admin, clinic manager, receptionist, doctor, nurse, HR, payroll,
      finance, manager, team leader, pharmacist, lab technician each land on their first page.
- [ ] Employee sign-in (`/employee-login`, code `sunrise`): the code is **shown on screen**; check in
      / check out in the header asks for location and works (geolocation allowed).
- [ ] Patient website (`/patient/`): sign in with a code on screen, book for self and family, track
      the live queue.
- [ ] Out-patient queue: reception checks in, doctor calls / starts / completes; waiting-room view.
- [ ] Leave, attendance correction, advance and loan (employee → manager → HR → finance payout).
- [ ] Payroll: this month's run awaiting approval; last month's payslips open.
- [ ] Messages, patient privacy requests, owner dashboard.
- [ ] Platform console (`/platform`): hospitals, products and trials, audit log; the demo hospital
      cannot be suspended (`DEMO_PROTECTED`).
- [ ] **Admissions & beds** (`/admissions`): admit to a free bed, transfer, discharge.
- [ ] **Billing & payments** (`/billing`): add a charge (GST from the rule), finalize, record a
      payment, printable view.
- [ ] **Pharmacy** (`/pharmacy`): dispense a medicine; the line appears on the patient's open bill.
- [ ] **Lab & radiology** (`/lab`): order a test, collect, enter and release a result; receptionist
      sees status only.
- [ ] **Nursing station** (`/nursing`): record vitals, open a chart.
- [ ] **Consultations** (`/consultations`): write and sign a note with a prescription.
- [ ] **Hospital intelligence** (owner, admin, clinic manager).
- [ ] Claim evidence upload (employee claim with a photo) works.
- [ ] Shared logins: changing the demo password of `owner@sunrise.test` is refused.
- [ ] The next morning: `demo reset: done` in the API log after 03:00 IST and today's queue has
      today's dates.

## 11. Switch-over and rollback

The two demos have separate databases: hospitals or bookings a visitor creates on one never appear on
the other. Both reset every night, so nothing needs to be moved.

**Switch-over** (after the checklist passes):

1. If clients use a custom address that today points at Render, lower its DNS TTL a day before,
   then replace the Render record with the **A record to the VM** and wait for it to resolve. Caddy
   obtains the certificate on the first visit after that (restart `caddy` if it gave up:
   `docker compose restart caddy`). Without a custom address, send clients the new address.
2. Give clients the Oracle demo's password if it differs from the Render one.
3. Keep the Render service running for at least a week. Pause it only with the owner's approval;
   do not delete it, its Neon project or branch `demo2`.

**Rollback:** point the DNS record (or the address you share) back at Render. `demo2` on Render was
never changed, so it works as before, but it shows the demo as frozen on 2026-12-07 (none of the
demo work added to `demo_for_oracle` after that); if it was suspended, resume it in the Render dashboard (the
free plan may take a minute to wake). Stop the VM's stack with `docker compose down` if needed; its
data is fictional and is recreated at the next start.
