/**
 * Migration 28: claim evidence files (owner decisions 2026-11-22).
 *
 * Only metadata lives here; the file itself is in object storage under `storage_key` (never in the
 * database). At most 3 files per request, images ~1 MB / PDFs up to 5 MB (checked in the API).
 * Retention: `delete_after` is set when the request is decided (insurance/other and rejected requests:
 * 90 days) or fully repaid (loans/advances: 60 days); a job then deletes the file and sets `deleted_at`.
 * The row stays as a record that a file existed.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE claim_attachments (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      claim_id             uuid NOT NULL,
      employee_id          uuid NOT NULL,
      storage_key          text NOT NULL UNIQUE,
      content_type         text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      size_bytes           integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
      sha256               text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
      file_name            text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 120),
      uploaded_by_user_id  uuid,
      created_at           timestamptz NOT NULL DEFAULT now(),
      delete_after         timestamptz,
      deleted_at           timestamptz,
      UNIQUE (organization_id, id),
      FOREIGN KEY (organization_id, claim_id) REFERENCES employee_claims (organization_id, id),
      FOREIGN KEY (organization_id, employee_id) REFERENCES employees (organization_id, id),
      FOREIGN KEY (organization_id, uploaded_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX claim_attachments_claim ON claim_attachments (organization_id, claim_id);
    CREATE INDEX claim_attachments_due ON claim_attachments (delete_after) WHERE deleted_at IS NULL;

    ALTER TABLE claim_attachments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE claim_attachments FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON claim_attachments
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  // Refuses while files exist, so stored objects are never orphaned silently.
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  const { rows } = await knex.raw(
    'SELECT count(*)::int AS n FROM claim_attachments WHERE deleted_at IS NULL',
  );
  if (rows[0].n > 0) {
    throw new Error(`${rows[0].n} stored claim file(s) exist; delete them before rolling back 28`);
  }
  await knex.raw('DROP TABLE IF EXISTS claim_attachments');
}
