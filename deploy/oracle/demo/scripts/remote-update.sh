#!/usr/bin/env bash
# DEMO ONLY (branch demo_for_oracle). Run by the CI job "Deploy the demo": deploys one commit to the
# demo VM over SSH. The VM's deploy user may run only update.sh with sudo
# (docs/deployment/demo-for-oracle.md, section 9).
#   deploy/oracle/demo/scripts/remote-update.sh <commit>
# Needs DEMO_SSH_HOST, DEMO_SSH_USER, DEMO_SSH_KEY (private key) and DEMO_SSH_KNOWN_HOSTS (the VM's
# pinned host key line); optionally DEMO_DEPLOY_PATH (default /opt/healthos-demo).
set -euo pipefail
commit="${1:-}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || {
  echo "remote-update: needs a full commit id" >&2
  exit 1
}
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
printf '%s\n' "$DEMO_SSH_KEY" > "$dir/key"
printf '%s\n' "$DEMO_SSH_KNOWN_HOSTS" > "$dir/known_hosts"
chmod 600 "$dir/key"
ssh -i "$dir/key" -o UserKnownHostsFile="$dir/known_hosts" -o StrictHostKeyChecking=yes \
  -o BatchMode=yes -o ConnectTimeout=20 "$DEMO_SSH_USER@$DEMO_SSH_HOST" \
  sudo "${DEMO_DEPLOY_PATH:-/opt/healthos-demo}/deploy/oracle/demo/scripts/update.sh" --ref "$commit"
