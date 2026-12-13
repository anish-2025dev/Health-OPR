# Self-hosted CI runner on an Oracle VM

Status (2026-12-11): guide only. The workflows still use `runs-on: ubuntu-latest`; they use this
runner only after the workflow change in step 7 is merged and the `CI_RUNNER` variable is set.

Why: CI on GitHub-hosted runners costs about 46 Actions minutes per run on the private repository.
A self-hosted runner does not use those minutes, so CI can run without making the repository public.
Check GitHub's billing page for the current status of self-hosted runner charges; GitHub announced a
small platform fee once and then postponed it.

## Rules before you start

- **Use a separate VM.** Never run the CI runner on the staging, demo or production VM. CI jobs use
  `sudo` (package installs, `/etc/hosts`, backup and restore scripts as root), so pull request code
  effectively gets root on the runner machine.
- **Keep the repository private.** On a public repository, other people's pull requests could run
  code on the VM.
- **The VM is ARM64.** The Always Free shapes large enough for CI are Ampere A1 (ARM). The free
  limit is 4 OCPU and 24 GB of memory **across all A1 VMs** in the account, so check what staging and
  the demo already use. Every digest-pinned image used in CI must have an ARM64 variant (step 7).

## Step 1: Create the VM

1. Oracle console: **Compute → Instances → Create instance**, name `healthos-ci-runner`.
2. Image: **Canonical Ubuntu 24.04** (not Minimal).
3. Shape: **Ampere → VM.Standard.A1.Flex**, 2 OCPU and 12 GB memory (or what the free limit leaves).
4. Networking: a public subnet for SSH. The runner needs only outbound HTTPS; open no other inbound
   port, and limit port 22 to your own IP where possible.
5. SSH keys: upload your public key.
6. Boot volume: 100 GB (the free limit is 200 GB across all volumes).

## Step 2: Prepare the machine

```bash
ssh ubuntu@<VM_PUBLIC_IP>
```

Must print `aarch64`:

```bash
uname -m
```

```bash
sudo apt-get update && sudo apt-get -y upgrade && sudo apt-get -y install git curl jq unzip ca-certificates
```

```bash
curl -fsSL https://get.docker.com | sudo sh
```

A 4 GB swap file as a safety net:

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Step 3: A user for the runner

```bash
sudo adduser --disabled-password --gecos "" runner
```

```bash
sudo usermod -aG docker runner
```

The workflows call `sudo` without a password, so this user needs passwordless sudo. This is the
reason the VM must be separate:

```bash
echo 'runner ALL=(ALL) NOPASSWD:ALL' | sudo tee /etc/sudoers.d/runner && sudo chmod 440 /etc/sudoers.d/runner
```

## Step 4: Register the runner with GitHub

1. GitHub: repository **Settings → Actions → Runners → New self-hosted runner**, **Linux**, **ARM64**.
   The page shows commands with a one-time token. Do not share or store the token.
2. On the VM:
   ```bash
   sudo su - runner
   ```
3. Run the page's **Download** commands as shown.
4. Run the page's **Configure** command (`./config.sh --url ... --token ...`):
   - runner group: Enter
   - runner name: `oracle-ci-1`
   - extra labels: `oracle`
   - work folder: Enter
5. ```bash
   exit
   ```

## Step 5: Run it as a service

```bash
cd /home/runner/actions-runner && sudo ./svc.sh install runner && sudo ./svc.sh start && sudo ./svc.sh status
```

GitHub **Settings → Actions → Runners** should show `oracle-ci-1` as **Idle**.

## Step 6: Housekeeping

Nightly Docker cleanup so the disk does not fill:

```bash
echo '0 3 * * * root docker system prune -af --filter "until=72h" >/dev/null 2>&1' | sudo tee /etc/cron.d/docker-prune
```

Automatic security updates:

```bash
sudo apt-get -y install unattended-upgrades
```

## Step 7: Workflow change (separate draft PR, not done yet)

All jobs in `ci.yml` and `qa.yml` say `runs-on: ubuntu-latest`. The planned change:

- every job uses `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`; setting the repository
  variable `CI_RUNNER=oracle` (Settings → Secrets and variables → Actions → Variables) sends jobs to
  this runner, deleting it sends them back to GitHub-hosted runners;
- each digest-pinned image (postgres, ZAP, Redocly, Newman, SonarQube) is checked for an ARM64
  variant; any replacement digest is shown to the owner first;
- steps that leave state behind on a reused machine (the `/etc/hosts` line, containers, state files)
  are made safe to repeat or cleaned up afterwards.

Notes:

- One runner runs one job at a time, so a full CI run takes longer than on GitHub-hosted runners.
  A second runner instance on the same VM is possible later, but the database jobs use the same
  ports; check that first.
- To remove the runner: `sudo ./svc.sh stop && sudo ./svc.sh uninstall`, then remove it under
  **Settings → Actions → Runners**.
