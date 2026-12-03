/**
 * DRAFT (not executed) — Phase 2, ADR 0013. Rename to the next migration timestamp, e.g.
 * apps/api/src/db/migrations/2026120X000033_messaging_outbox_jobs.js
 *
 * Tables live in public until Phase 4 moves them to the `messaging` schema.
 * - outbox: written in the same transaction as the business change (tenant RLS forced, like every tenant table).
 * - inbox: consumer dedupe (consumer, event_id) written in the same transaction as the consumer's effect.
 * - jobs: work queue claimed with FOR UPDATE SKIP LOCKED by the worker (system context).
 * - consumer_offsets: last applied aggregate version per consumer (out-of-order protection).
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";
const TENANT_TABLES = ['outbox', 'inbox', 'jobs', 'consumer_offsets'];

export async function up(knex) {
  await knex.raw(`
    SET LOCAL lock_timeout = '5s';

    CREATE TABLE outbox (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
      type               text NOT NULL CHECK (type ~ '^(platform|identity|hrs|opr)\\.[a-z_]+\\.[a-z_]+$'),
      version            integer NOT NULL CHECK (version >= 1),
      aggregate_type     text NOT NULL,
      aggregate_id       uuid NOT NULL,
      aggregate_version  bigint NOT NULL CHECK (aggregate_version >= 1),
      payload            jsonb NOT NULL,
      correlation_id     text,
      causation_id       text,
      occurred_at        timestamptz NOT NULL DEFAULT now(),
      published_at       timestamptz,
      UNIQUE (aggregate_type, aggregate_id, aggregate_version)
    );
    CREATE INDEX outbox_unpublished ON outbox (occurred_at) WHERE published_at IS NULL;

    CREATE TABLE jobs (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    uuid REFERENCES organizations(id) ON DELETE RESTRICT,
      queue              text NOT NULL CHECK (queue ~ '^(platform|identity|hrs|opr|messaging)\\.[a-z_.]+$'),
      kind               text NOT NULL,
      dedupe_key         text,
      payload            jsonb NOT NULL DEFAULT '{}'::jsonb,
      status             text NOT NULL DEFAULT 'queued'
                           CHECK (status IN ('queued', 'running', 'done', 'dead')),
      attempts           integer NOT NULL DEFAULT 0,
      max_attempts       integer NOT NULL DEFAULT 12 CHECK (max_attempts BETWEEN 1 AND 50),
      run_at             timestamptz NOT NULL DEFAULT now(),
      locked_until       timestamptz,
      last_error         text,
      event_id           uuid,
      created_at         timestamptz NOT NULL DEFAULT now(),
      updated_at         timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX jobs_dedupe ON jobs (queue, dedupe_key) WHERE dedupe_key IS NOT NULL;
    CREATE INDEX jobs_ready ON jobs (queue, run_at) WHERE status = 'queued';
    CREATE INDEX jobs_dead ON jobs (created_at) WHERE status = 'dead';

    CREATE TABLE inbox (
      consumer           text NOT NULL,
      event_id           uuid NOT NULL,
      organization_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
      processed_at       timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (consumer, event_id)
    );

    CREATE TABLE consumer_offsets (
      consumer           text NOT NULL,
      organization_id    uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
      aggregate_type     text NOT NULL,
      aggregate_id       uuid NOT NULL,
      last_version       bigint NOT NULL,
      updated_at         timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (consumer, aggregate_type, aggregate_id)
    );
  `);
  for (const table of TENANT_TABLES) {
    // jobs.organization_id may be NULL for platform-wide jobs: those rows are visible only in system context.
    await knex.raw(`
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${table}
        USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
        WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
    `);
  }
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS consumer_offsets, inbox, jobs, outbox');
}
