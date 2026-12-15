# CI on your own computer (self-hosted runner)

Owner decision 2026-12-15: CI runs on the owner's own computer instead of GitHub's machines, so pull
requests no longer use the private repository's Actions minutes. One repository variable switches it:

| `CI_RUNNER` (Settings → Secrets and variables → Actions → Variables) | Where CI and QA jobs run |
| -------------------------------------------------------------------- | ------------------------ |
| `self-hosted`                                                        | your computer            |
| not set (deleted)                                                    | GitHub's `ubuntu-latest` |

Exceptions, always on GitHub's machines: **Dependabot's runs** (its pull requests install new,
unreviewed packages, which must not run on your computer with `sudo`), the uptime monitor
(`monitor.yml`, scheduled: your computer may be off) and the production deploy (`deploy-production.yml`).

Draft pull requests still run nothing. Mark a draft "Ready for review" while the runner is on.

## What the computer needs

- **Linux x64**: Ubuntu 22.04 or 24.04, either installed directly or in **WSL2** on Windows.
- **Docker Engine with the Compose plugin, inside that Linux.** On Windows, do not use Docker Desktop for
  this: the ZAP and Newman checks use `--network host`, which needs Docker Engine running inside WSL.
- 8 GB of memory or more, 4 CPU cores, 40 GB of free disk.
- Free ports while CI runs: 80, 443, 5432, 5433, 6379 and 9000.
- `sudo` without a password for the runner's user (jobs create database certificates, run the backup
  scripts, install the browser's system libraries and add `patient.localhost` to `/etc/hosts`).

One runner runs the jobs one after another, so a full run takes longer than on GitHub (where about 20
jobs run side by side), and costs nothing.

## 1. Prepare Linux

**Windows only:** in PowerShell as administrator, `wsl --install -d Ubuntu-24.04`, restart, open
"Ubuntu 24.04" from the Start menu and create your Linux user. If Docker Desktop is installed, open its
Settings → Resources → WSL integration and switch it **off** for Ubuntu-24.04.

In the Ubuntu terminal:

```bash
sudo apt-get update
sudo apt-get install -y git curl jq unzip shellcheck postgresql-client
curl -fsSL https://get.docker.com | sudo sh
```

`get.docker.com` is Docker's official install script (docs.docker.com/engine/install/ubuntu). Check:
`sudo docker run --rm hello-world`.

## 2. A separate user for the runner

The runner gets its own Linux user, so CI never touches your own files and development copy:

```bash
sudo adduser --disabled-password --gecos "" ci-runner
sudo usermod -aG docker ci-runner
echo 'ci-runner ALL=(ALL) NOPASSWD:ALL' | sudo tee /etc/sudoers.d/ci-runner
sudo chmod 440 /etc/sudoers.d/ci-runner && sudo visudo -c
```

That user can do anything as root on this Linux, which is why only this private repository may use the
runner (section 6).

## 3. Register the runner

On GitHub: repository → **Settings → Actions → Runners → New self-hosted runner** → **Linux**, **x64**.
GitHub shows a download and a `./config.sh --url ... --token ...` command. The token works for one
hour; never paste it in a chat or a file.

Run GitHub's commands **as `ci-runner`**, in its home folder:

```bash
sudo -iu ci-runner
mkdir actions-runner && cd actions-runner
# the download and tar commands from GitHub's page, then:
./config.sh --url https://github.com/<owner>/Health-OPR --token <token from the page>
```

Press Enter for every question (default name, labels `self-hosted, Linux, X64`, work folder `_work`).

## 4. The cleanup hook

GitHub's machines are new for every job; yours is not. `scripts/ci/runner-job-hook.sh` runs before and
after every job and removes the Compose stacks, volumes and test containers that CI started from the
runner's work folder, and takes back files that `sudo` steps left owned by root. Stacks started
anywhere else are left alone.

Copy it **outside** the runner and work folders (a branch must not be able to change what runs on your
computer). From your own user, with your own up-to-date copy of the repository:

```bash
sudo install -D -o ci-runner -g ci-runner -m 755 <your copy>/scripts/ci/runner-job-hook.sh \
  /home/ci-runner/ci-hooks/runner-job-hook.sh
```

Then as `ci-runner` (`sudo -iu ci-runner`):

```bash
cat >> ~/actions-runner/.env <<'EOF'
ACTIONS_RUNNER_HOOK_JOB_STARTED=/home/ci-runner/ci-hooks/runner-job-hook.sh
ACTIONS_RUNNER_HOOK_JOB_COMPLETED=/home/ci-runner/ci-hooks/runner-job-hook.sh
EOF
```

When the hook changes in the repository, copy it again (the copy is not updated by itself).

## 5. Start it as a service

```bash
exit                                   # back to your own user
cd /home/ci-runner/actions-runner
sudo ./svc.sh install ci-runner
sudo ./svc.sh start
sudo ./svc.sh status
```

On GitHub the runner now shows **Idle**. On WSL the service needs systemd, which Ubuntu 24.04 in WSL
has by default (`systemctl is-system-running` answers). WSL stops Linux some minutes after its last
window closes: keep an Ubuntu window open while CI runs.

Finally set the repository variable `CI_RUNNER` to `self-hosted`. To go back to GitHub's machines,
delete the variable; nothing else changes.

## 6. Rules that keep your computer safe

- Use the runner only for this **private** repository. Never attach it to a public repository: anyone
  could open a pull request and run code on your computer.
- Anyone who can push a branch here can run code on your computer as root. Give write access only to
  people you trust with that.
- Deploy jobs send the demo server's SSH key through your computer for a moment (written to a temporary
  folder, deleted at the end of the step).
- Keep Ubuntu updated (`sudo apt-get update && sudo apt-get upgrade`).

## Daily use

1. Before marking a draft ready: open Ubuntu, and stop your own development stack
   (`docker compose down` in your own copy) so the ports are free. If your own copy's folder is also
   called `Health-OPR`, CI uses the same Compose name, so this step is needed.
2. Mark the draft ready; the jobs show "Waiting for a runner" for a moment, then run one by one.
3. Now and then free disk: `sudo docker image prune -a -f && sudo docker builder prune -f`.

## When something goes wrong

| What you see                                           | Cause and fix                                                                                                                       |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Jobs stay "Waiting for a runner"                       | The computer, Ubuntu or the service is off. Open Ubuntu, `sudo ./svc.sh status` in `/home/ci-runner/actions-runner`, start it.      |
| `permission denied ... docker.sock`                    | `ci-runner` is not in the `docker` group: `sudo usermod -aG docker ci-runner`, then `sudo ./svc.sh stop && sudo ./svc.sh start`.    |
| `sudo: a password is required`                         | The sudoers line from section 2 is missing.                                                                                         |
| `address already in use` / `port is already allocated` | Your own stack or another program uses a port from the list above. Stop it and re-run the failed jobs.                              |
| ZAP or Newman cannot reach `localhost`                 | Docker Desktop is used instead of Docker Engine inside Linux (section 1).                                                           |
| `Set up runner` step fails                             | The hook failed: check the path in `~/actions-runner/.env` and that the file is executable.                                         |
| Checkout fails with `EACCES` / permission denied       | The hook is not set up (section 4), so root-owned files were left: `sudo chown -R ci-runner: /home/ci-runner/actions-runner/_work`. |
| Need CI urgently while the computer is away            | Delete the `CI_RUNNER` variable: the next run uses GitHub's machines (and Actions minutes).                                         |
