# Deploying on an Oracle Cloud Always Free VM

Owner decision (2026-11-22): the final deployment of `main` runs on **one Oracle Cloud VM** with
**PostgreSQL on the same server**, starting from a **new, empty database**. This guide uses only the
files in [`deploy/oracle`](../../deploy/oracle). Everything here was rehearsed end to end on a local
machine (fresh start, migrations, first login, backup, encrypted off-server copy, restore drill,
redeploy), and CI repeats that rehearsal on every pull request (`deploy-kit` job).

```text
Internet ──443──▶ web (Caddy: HTTPS, staff app, patient website)
                    └── /api ──▶ api (Express) ──TLS──▶ db (PostgreSQL 17)
                                        └──────────────▶ redis
migrate: one-shot, runs every migration before api starts
```

Only Caddy listens on the internet (ports 80 and 443). The database and Redis are reachable only
inside the server's private Docker network, and even there the API must use TLS and verifies the
database certificate. The API connects as a role that is not a superuser and cannot bypass
row-level security.

> **Cost.** Stay inside Oracle's _Always Free_ limits (check Oracle's current Always Free page when
> you create the VM; limits change). Set a budget alert in the Oracle console at a small amount so any
> accidental paid resource is noticed. Nothing in this guide needs a paid service.

## 1. Create the VM (owner, Oracle console)

1. Create an Oracle Cloud account with home region **India West (Mumbai)** or **India South
   (Hyderabad)**. The home region cannot be changed later, and Always Free compute is only in the
   home region.
2. Compute → Instances → Create:
   - Image: **Ubuntu 24.04** (or 22.04).
   - Shape: **VM.Standard.A1.Flex** (Ampere, Always Free eligible). 2 OCPU / 12 GB is plenty to start.
     If Oracle reports "out of capacity", retry later or try another availability domain.
   - Boot volume: 100 GB is enough (within the Always Free block storage allowance).
   - Add your SSH public key. Keep the private key safe; it is the only way in.
3. Note the instance's **public IP**. Reserve it (Networking → Reserved public IPs) so it does not
   change if the VM is stopped.
4. Networking → the VM's subnet → Security list → add **ingress** rules from `0.0.0.0/0`:
   TCP **80**, TCP **443** (and UDP 443 for HTTP/3, optional). Leave SSH (22) as it is; restrict it to
   your own IP if you can.

## 2. DNS

Create two **A records** pointing at the VM's public IP, for example:

| Name                    | Used for                                |
| ----------------------- | --------------------------------------- |
| `app.<your-domain>`     | staff/employee app and platform console |
| `patient.<your-domain>` | patient website (QR codes and links)    |

Wait until both resolve (`dig +short app.<your-domain>`) before the first start: Caddy needs them to
obtain HTTPS certificates.

## 3. Prepare the server (SSH in as `ubuntu`)

```bash
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y git age openssl ca-certificates
# Docker Engine + Compose plugin from Docker's own repository:
#   https://docs.docker.com/engine/install/ubuntu/
sudo usermod -aG docker ubuntu   # then log out and back in

# Oracle's Ubuntu images ship a host firewall that only allows SSH. Open 80 and 443:
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Turn on automatic security updates (`sudo dpkg-reconfigure -plow unattended-upgrades`).

## 4. Get the code

The repository is private. Create a **read-only deploy key** for the server (GitHub → repository →
Settings → Deploy keys; generate the key pair on the server with `ssh-keygen -t ed25519`), then:

```bash
sudo mkdir -p /opt/healthos && sudo chown ubuntu: /opt/healthos
git clone git@github.com:anish-2025dev/health-opr.git /opt/healthos
cd /opt/healthos/deploy/oracle
```

## 5. Settings

```bash
scripts/init-env.sh production   # creates .env (mode 600) with fresh random secrets
                                 # (the staging VM uses "staging": docs/deployment/staging.md)
nano .env                    # set APP_DOMAIN, PATIENT_DOMAIN, ACME_EMAIL, providers (see below)
sudo scripts/make-db-certs.sh   # private CA + database certificate in secrets/ (not in git)
```

In `.env`:

- `APP_DOMAIN`, `PATIENT_DOMAIN`: the two DNS names from step 2 (no `https://`).
- `ACME_EMAIL`: the address Let's Encrypt writes to about certificates.
- `BOOTSTRAP_PLATFORM_ADMIN_EMAIL` / `_PASSWORD`: the first platform-console login (12+ characters;
  it must be changed at first sign-in).
- SMS (MSG91), WhatsApp and claim-file storage: the same variables as the root `.env.example`,
  explained there. Leave a provider empty until its account and templates are approved.
- Claim files: create a **private** Object Storage bucket (Storage → Buckets, visibility _Private_),
  a **Customer Secret Key** (Profile → Customer secret keys) for the S3 compatibility API, and set
  `STORAGE_PROVIDER=s3`, `S3_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`,
  `S3_REGION=<region>` (e.g. `ap-mumbai-1`), `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`,
  `S3_FORCE_PATH_STYLE=true`. Your namespace is shown on the bucket page.

Never commit `.env` or anything in `secrets/` (both are git-ignored), and never paste them into chat
or tickets.

## 6. Start

```bash
docker compose up -d --build --wait
docker compose ps                  # migrate: Exited (0); db, redis, api, web: healthy
docker compose logs migrate        # "Batch 1 run: 31 migrations" on the first start
curl -s https://app.<your-domain>/api/v1/health/ready
```

The first build takes several minutes on the VM. Then sign in at `https://app.<your-domain>/platform`
with the bootstrap login, set a new password, remove `BOOTSTRAP_PLATFORM_ADMIN_PASSWORD` from `.env`
and run `docker compose up -d` again.

WhatsApp webhook URL for Meta: `https://app.<your-domain>/api/v1/webhooks/whatsapp`.

## 7. Backups and the restore drill

`scripts/backup.sh` dumps the database every night at 02:15 IST into `BACKUP_DIR` (root-only),
keeps `BACKUP_KEEP_LOCAL_DAYS` days there, and, when configured, uploads an **encrypted** copy to a
separate bucket. `scripts/restore-drill.sh` restores the newest backup into a scratch database,
compares every table's row count, the row-level-security policies and the latest migration with the
live database, then drops the scratch database. It runs on the 1st of each month and logs to
`BACKUP_DIR/restore-drill.log`.

A copy only on the same VM does not survive losing the VM, so set up the off-server copy:

1. On **your own computer** (not the server): `age-keygen -o healthos-backup.key`. Store this file
   in a password manager or offline; without it backups cannot be read. Put the printed
   **public key** (`age1…`) in `BACKUP_AGE_RECIPIENT`.
2. Create a second **private** bucket just for backups, and a Customer Secret Key. Set
   `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`,
   `BACKUP_S3_SECRET_ACCESS_KEY`.
3. Add a lifecycle rule on that bucket that deletes objects after the number of days you choose.
   **Owner decision needed:** how long database backups are kept (they contain patient and payroll
   data, so keep it no longer than needed; uploaded claim files are not in these backups).

Then install the timers and run both once by hand:

```bash
sudo scripts/install-timers.sh
sudo scripts/backup.sh
sudo scripts/restore-drill.sh      # must end with "restore drill PASSED"
```

Record the first drill's date and result in `docs/operations/runbook.md` (R-8).

**Restoring from the off-server copy** (also a good drill twice a year): download a `.dump.age`
file from the backup bucket to your computer, decrypt it there with
`age -d -i healthos-backup.key -o restore.dump healthos-….dump.age`, copy `restore.dump` to the
server and run `sudo scripts/restore-drill.sh /path/restore.dump`. To actually replace the live
database (disaster recovery only, with the owner's approval): stop the API
(`docker compose stop api web`), restore with `pg_restore --clean --if-exists` into the live
database, then start again.

## 8. Updating to a new version

Production is updated with a **release tag** from GitHub Actions → **Deploy to production** (see
`docs/operations/release-process.md`; set-up in `docs/deployment/staging.md`). The same can be done
by hand on the server:

```bash
sudo /opt/healthos/deploy/oracle/scripts/update.sh --ref v2026.12.01
```

`update.sh` takes a backup, checks out exactly that release (production refuses anything not on
`main`), builds images tagged with its commit, lets `migrate` apply new migrations before the API
starts, and waits until both sites are healthy through HTTPS. If they are not, it rolls back to the
previous release by itself, unless the release changed the database (then it alerts and a person
decides: `scripts/rollback.sh`). Releases are listed in `state/releases.log`.

Since QA Q3 (2026-11-24) Caddy runs as an unprivileged user (uid 10001), not root. `update.sh` and
`rollback.sh` hand the certificate volumes to that user before every start, so a server set up with an
older release needs no manual step.

## 9. Monitoring

- `scripts/install-timers.sh` also installs a **health check every 15 minutes**
  (`scripts/health-check.sh`): both sites through HTTPS, every container healthy, certificates valid
  for more than 14 days, free disk space, the newest backup younger than 26 hours, the last restore
  drill passed. It alerts once when a problem starts and once when it is over. A failed backup,
  restore drill or staging reset alerts at once.
- Alerts go to **Telegram** when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set in `.env`.
- From outside, the GitHub **Monitor** workflow checks production and staging every 30 minutes and
  opens a GitHub issue (emailed to you) while one is down.
- Readiness by hand: `https://app.<your-domain>/api/v1/health/ready`. Last check result on the server:
  `cat /opt/healthos/deploy/oracle/state/health.txt`.
- Logs: `docker compose logs -f api` (rotated, 5 × 10 MB per service). Background jobs that fail
  three times in a row log `alert: "background_job_failing"` (see the runbook).

## 10. Go-live checklist (owner actions, in order)

1. Steps 1–7 done, the first restore drill PASSED and recorded. The staging server is running
   (`docs/deployment/staging.md`) and the release has passed there.
2. Providers live: MSG91 DLT templates, WhatsApp authentication template, claim-file bucket.
3. Shut down the temporary Render services and the Neon database (no data is carried over).
4. Delete the obsolete `demo` branch and its Render services.

## Troubleshooting

| Symptom                                                  | Check                                                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Browser cannot connect                                   | Security list (step 1.4) and `iptables` (step 3) both allow 80/443; DNS points at the reserved IP                                  |
| `docker compose logs web` shows ACME errors              | DNS not resolving yet, or port 80 blocked: Let's Encrypt validates over port 80                                                    |
| `api` restarts with "Invalid environment configuration"  | The message names the variable; values are never printed                                                                           |
| `db` exits: "private key file has group or world access" | `sudo chown 70:70 secrets/db-certs/server.key && sudo chmod 600 secrets/db-certs/server.key` (uid 70 is postgres in the container) |
| `migrate` failed                                         | `docker compose logs migrate`; the API does not start until migrations succeed                                                     |
