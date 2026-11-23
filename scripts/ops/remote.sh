#!/usr/bin/env bash
# Runs one deploy-kit script on a server over SSH (deploy workflows).
#   scripts/ops/remote.sh update.sh --ref <commit-or-tag>
#   scripts/ops/remote.sh rollback.sh
# Needs SSH_HOST, SSH_USER, SSH_KEY (private key) and SSH_KNOWN_HOSTS (the server's pinned host key
# line), and optionally DEPLOY_PATH (default /opt/healthos). The server allows this user to run only
# the deploy scripts with sudo (docs/deployment/staging.md).
set -euo pipefail
script="$1"
shift
case "$script" in update.sh | rollback.sh | health-check.sh) ;; *)
  echo "Not allowed: $script" >&2
  exit 1
  ;;
esac
for arg in "$@"; do
  [[ "$arg" =~ ^[A-Za-z0-9._/-]+$ ]] || {
    echo "Unsafe argument: $arg" >&2
    exit 1
  }
done
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
printf '%s\n' "$SSH_KEY" > "$dir/key"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$dir/known_hosts"
chmod 600 "$dir/key"
ssh -i "$dir/key" -o UserKnownHostsFile="$dir/known_hosts" -o StrictHostKeyChecking=yes \
  -o BatchMode=yes -o ConnectTimeout=20 "$SSH_USER@$SSH_HOST" \
  sudo "${DEPLOY_PATH:-/opt/healthos}/deploy/oracle/scripts/$script" "$@"
