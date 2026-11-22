#!/usr/bin/env bash
# Daily database backup (run by the healthos-backup systemd timer, or by hand with sudo).
#   1. pg_dump (custom format, compressed) into BACKUP_DIR, readable by root only
#   2. checks the file can be read back by pg_restore
#   3. if BACKUP_AGE_RECIPIENT and BACKUP_S3_BUCKET are set: encrypts it with that age public key and
#      uploads it to a separate private bucket (the server cannot decrypt its own off-site copies)
#   4. deletes local copies older than BACKUP_KEEP_LOCAL_DAYS
# Claim files live in Object Storage, not in the database, so they are not in these backups.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env

KEEP_DAYS="${BACKUP_KEEP_LOCAL_DAYS:-7}"
umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/healthos-$stamp.dump"

log "backup: dumping database $POSTGRES_DB"
db_exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=9 > "$file.partial"
db_exec pg_restore --list < "$file.partial" > /dev/null
mv "$file.partial" "$file"
log "backup: wrote $(basename "$file") ($(du -h "$file" | cut -f1))"

if [[ -n "${BACKUP_AGE_RECIPIENT:-}" && -n "${BACKUP_S3_BUCKET:-}" ]]; then
  age --recipient "$BACKUP_AGE_RECIPIENT" --output "$file.age" "$file"
  docker run --rm \
    -e AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" \
    -e AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" \
    -e AWS_DEFAULT_REGION="${BACKUP_S3_REGION:-auto}" \
    -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
    -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
    -v "$BACKUP_DIR:/backups:ro" \
    amazon/aws-cli:2.27.0 s3 cp "/backups/$(basename "$file.age")" \
    "s3://$BACKUP_S3_BUCKET/database/$(basename "$file.age")" \
    --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors
  rm -f "$file.age"
  log "backup: encrypted copy uploaded to the off-server bucket"
else
  log "backup: WARNING no off-server copy (set BACKUP_AGE_RECIPIENT and BACKUP_S3_* in .env)"
fi

find "$BACKUP_DIR" -maxdepth 1 -name 'healthos-*.dump' -mtime +"$KEEP_DAYS" -delete
log "backup: done"
