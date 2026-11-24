# Staging environment (QA server)

Owner decisions (2026-11-23): a **permanent staging server**, separate from production, for long-term
testing. Every change merged into **`qa`** that passes CI is deployed there automatically. Production
is deployed **by hand** with a release tag. Alerts go to **GitHub email and Telegram**. Staging shows
a **STAGING banner** on every page. This replaces the earlier "no staging environment" decision.

```text
feature branch ──PR──▶ qa ──CI green──▶ STAGING VM (automatic)   fictional data, codes on screen
                        │                    └─ smoke test, browser checks, load and security scans
                        └──PR (owner review)──▶ main ──release tag──▶ "Deploy to production" (manual)
                                                                       └─ PRODUCTION VM
```

## What keeps staging away from production

| Separation | How                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hardware   | Its own VM. Load tests and security scans can never slow down or break production.                                                                                                    |
| Data       | **Fictional only**, rebuilt by `scripts/reset-staging.sh` (weekly, and on demand). Never copy production data to staging.                                                             |
| Messages   | No SMS or WhatsApp provider. The fictional hospital's codes are shown on screen (`SMS_DEMO_CODES`). `scripts/lib.sh` refuses to run staging with an SMS key or WhatsApp provider set. |
| Secrets    | Its own `.env`: different app secret, database passwords, buckets and SSH keys. A staging login never works on production.                                                            |
| Addresses  | `staging.<your-domain>` and `staging-patient.<your-domain>`, plus the STAGING banner on every page.                                                                                   |
| Deploys    | Staging deploys only `qa` (automatically). Production refuses anything that is not a tagged commit on `main` that passed CI (`deploy-production.yml`, `update.sh`).                   |

## What runs where

|                   | Staging                                                                | Production                                                |
| ----------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| Settings template | `deploy/oracle/.env.staging.example`                                   | `deploy/oracle/.env.example`                              |
| Deploys           | automatic after CI on `qa` (`ci.yml` → `deploy-staging`)               | manual: Actions → **Deploy to production** with a tag     |
| Each deploy       | backup → exact commit → health check → automatic rollback if unhealthy | same, plus an outside smoke test and rollback if it fails |
| Backups           | daily, 3 days kept locally (exercises the backup path)                 | daily, encrypted off-server copy                          |
| Restore drill     | monthly                                                                | monthly                                                   |
| Health check      | every 15 min on the server, every 30 min from GitHub                   | same                                                      |
| Data reset        | weekly (Sunday 04:00 IST) and on demand                                | never (the script refuses)                                |

## Setting it up (owner, once)

These steps need your accounts; everything else is already in the repository and rehearsed in CI
(`staging-kit` job: start, environment rules, data reset, backup, health check, two releases and a
rollback).

### 1. Oracle account (protects production too)

1. Upgrade the account to **Pay As You Go** (Billing → Upgrade). Always Free resources stay free, and
   Oracle no longer reclaims idle Always Free VMs, which matters for production.
2. Create a **budget alert** at a small amount (Billing → Budgets), so any charge is noticed at once.

### 2. Two VMs

Follow `docs/deployment/oracle-cloud.md` §1–§3 twice. Suggested split of the Always Free Arm
allowance (check Oracle's current limits):

| VM         | Shape                              | Name               |
| ---------- | ---------------------------------- | ------------------ |
| Production | VM.Standard.A1.Flex, 2 OCPU, 12 GB | `healthos-prod`    |
| Staging    | VM.Standard.A1.Flex, 1 OCPU, 6 GB  | `healthos-staging` |

Reserve both public IPs. DNS: four A records.

| Name                                                     | Points at     |
| -------------------------------------------------------- | ------------- |
| `app.<your-domain>`, `patient.<your-domain>`             | production IP |
| `staging.<your-domain>`, `staging-patient.<your-domain>` | staging IP    |

### 3. On each VM: code and settings

As in the Oracle guide §4–§6, with the environment named:

```bash
cd /opt/healthos/deploy/oracle
scripts/init-env.sh staging        # on the staging VM ("production" on the production VM)
nano .env                          # domains, ACME_EMAIL, Telegram, buckets
sudo scripts/make-db-certs.sh
docker compose up -d --build --wait
sudo scripts/install-timers.sh     # backup, restore drill, health check (+ weekly reset on staging)
```

On staging, load the fictional hospital once:

```bash
sudo scripts/reset-staging.sh --yes
```

Logins: `owner@staging-clinic.test`, `hr@…`, `reception@…` and the other roles (two per role, all
`@staging-clinic.test`), password `STAGING_DEMO_PASSWORD` from `.env`. Employees and patients use the
fictional numbers `90000 00xxx`; their codes appear on screen.

### 4. A deploy user that can only deploy

On **each** VM, a separate user for GitHub Actions that cannot change the code or read `.env`, and may
run only the deploy scripts with sudo:

```bash
sudo adduser --disabled-password --gecos "" deployer
sudo mkdir -p /home/deployer/.ssh && sudo chmod 700 /home/deployer/.ssh
# On your computer: ssh-keygen -t ed25519 -f healthos-staging-deploy -C "github staging deploy"
# Put the PUBLIC key (healthos-staging-deploy.pub) on the server:
sudo nano /home/deployer/.ssh/authorized_keys
sudo chown -R deployer: /home/deployer/.ssh && sudo chmod 600 /home/deployer/.ssh/authorized_keys
echo 'deployer ALL=(root) NOPASSWD: /opt/healthos/deploy/oracle/scripts/update.sh, /opt/healthos/deploy/oracle/scripts/rollback.sh, /opt/healthos/deploy/oracle/scripts/health-check.sh' |
  sudo tee /etc/sudoers.d/healthos-deployer && sudo chmod 440 /etc/sudoers.d/healthos-deployer
sudo visudo -c
```

`/opt/healthos` stays owned by `ubuntu`, so `deployer` cannot edit the scripts it is allowed to run.
Use **different** key pairs for staging and production.

### 5. GitHub settings

Settings → Secrets and variables → Actions.

| Kind     | Name                                                                  | Value                                                                                  |
| -------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Variable | `STAGING_SSH_HOST`                                                    | staging IP (setting this switches on automatic staging deploys)                        |
| Variable | `STAGING_APP_URL`, `STAGING_PATIENT_URL`                              | `https://staging.<your-domain>`, `https://staging-patient.<your-domain>`               |
| Secret   | `STAGING_SSH_KEY`                                                     | the **private** staging deploy key                                                     |
| Secret   | `STAGING_SSH_KNOWN_HOSTS`                                             | output of `ssh-keyscan -t ed25519 <staging IP>` (check the fingerprint against the VM) |
| Variable | `PRODUCTION_SSH_HOST`, `PRODUCTION_APP_URL`, `PRODUCTION_PATIENT_URL` | production IP and URLs                                                                 |
| Variable | `PRODUCTION_DEPLOYERS`                                                | GitHub logins allowed to deploy production, comma-separated                            |
| Secret   | `PRODUCTION_SSH_KEY`, `PRODUCTION_SSH_KNOWN_HOSTS`                    | as for staging, production key                                                         |
| Secret   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`                              | from step 6                                                                            |

Optional: `STAGING_SSH_USER` / `PRODUCTION_SSH_USER` (default `deployer`) and
`STAGING_DEPLOY_PATH` / `PRODUCTION_DEPLOY_PATH` (default `/opt/healthos`).

### 6. Telegram alerts

1. In Telegram, talk to **@BotFather** → `/newbot` → copy the bot token.
2. Send any message to your new bot, then open
   `https://api.telegram.org/bot<token>/getUpdates` in a browser and copy `chat.id`.
3. Put both in GitHub secrets (step 5) and in each VM's `.env` (`TELEGRAM_BOT_TOKEN`,
   `TELEGRAM_CHAT_ID`). Messages describe the system only, never patient or employee data.

GitHub email alerts need nothing: the **Monitor** workflow opens an issue labelled `incident` when an
environment fails, and GitHub emails you (watch the repository, or at least its issues).

**Cost (private repository):** the Monitor runs from `main` every 30 minutes, but starts no job until
`PRODUCTION_APP_URL` or `STAGING_APP_URL` is set. Once both are set it uses roughly 2 × 48 job-minutes
a day (about 2,900 a month), more than GitHub's 2,000 free private minutes. Either lower the schedule
in `.github/workflows/monitor.yml` (for example hourly, production only) or use a free external
uptime checker instead, and rely on the VM's own `scripts/health-check.sh` for Telegram alerts.

## Daily use

- **Testers** use `https://staging.<your-domain>` with the fictional logins. Anything can be tried
  there; it is reset every Sunday, or on demand with `sudo scripts/reset-staging.sh --yes`.
- **A deploy failed?** The `deploy-staging` job shows why. The server rolled back by itself unless the
  change touched the database, in which case Telegram says so and staging stays on the new release
  for someone to fix forward.
- **Release to production:** `docs/operations/release-process.md`.

## Costs

The two VMs, both databases, HTTPS, backups (within the Always Free Object Storage allowance) and all
the testing tools are free. Only production SMS/WhatsApp messages cost money, and a domain name if you
do not have one.
