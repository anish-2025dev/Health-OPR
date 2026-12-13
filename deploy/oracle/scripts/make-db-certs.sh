#!/usr/bin/env bash
# Creates a private certificate authority and a TLS certificate for the database (host name `db`).
# The API verifies the database certificate against this CA (sslmode=verify-full). Run once, with
# sudo (the key must belong to the container's postgres user, uid 70). Valid for 10 years.
# Optional argument: another folder for the certificates (the Oracle demo stack passes
# deploy/oracle/demo/secrets/db-certs). Without it: deploy/oracle/secrets/db-certs, as before.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"

CERT_DIR="${1:-$DEPLOY_DIR/secrets/db-certs}"
if [[ -f "$CERT_DIR/server.crt" ]]; then
  echo "Certificates already exist in $CERT_DIR; not replacing them." >&2
  exit 0
fi
mkdir -p "$CERT_DIR"
CERT_DIR="$(cd "$CERT_DIR" && pwd)"
# Each file below carries its own permissions; the folders only need to be traversable.
chmod 755 "$(dirname "$CERT_DIR")"
cd "$CERT_DIR" || exit 1
umask 077

openssl req -new -x509 -nodes -days 3650 -newkey rsa:3072 -sha256 \
  -subj "/CN=HealthOS database CA" -keyout ca.key -out ca.crt
openssl req -new -nodes -newkey rsa:3072 -sha256 -subj "/CN=db" -keyout server.key -out server.csr
printf 'subjectAltName=DNS:db\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n' > ext.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 3650 -sha256 \
  -extfile ext.cnf -out server.crt
rm -f server.csr ext.cnf ca.srl

# The CA private key is only needed to issue a new certificate: keep it root-only.
chmod 600 ca.key
# Readable by the API container (it verifies the server with it); it is not secret.
chmod 644 ca.crt server.crt
chmod 755 "$CERT_DIR"
# PostgreSQL refuses a key that other users can read; uid 70 is postgres in the alpine image.
chown 70:70 server.key
chmod 600 server.key
echo "Database certificates created in $CERT_DIR"
