#!/bin/bash
# Runs once, when the database volume is first created.
# Network connections must use TLS and a password; plain-text network connections are refused.
# The local socket (inside the db container only) is used by backups and the restore drill.
set -euo pipefail

cat > "$PGDATA/pg_hba.conf" <<'HBA'
# TYPE     DATABASE  USER  ADDRESS  METHOD
local      all       all            scram-sha-256
hostssl    all       all   all      scram-sha-256
hostnossl  all       all   all      reject
HBA
