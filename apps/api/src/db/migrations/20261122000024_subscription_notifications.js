/**
 * Migration 24: delivery records for subscription warnings (Suntek Part 2 §9).
 *
 * One row per subscription, kind and expiry moment: the unique key makes the 3-day warning
 * idempotent (a retried or concurrent job cannot send it twice), and a renewal that moves expires_at
 * naturally allows a new warning for the new date. Statuses record what happened to the delivery.
 */

const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE subscription_notifications (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id  uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      subscription_id  uuid NOT NULL,
      kind             text NOT NULL CHECK (kind IN ('expiry_3d')),
      expires_at       timestamptz NOT NULL,
      status           text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'sent', 'partly_sent', 'no_channel', 'failed', 'cancelled')),
      attempts         integer NOT NULL DEFAULT 0,
      recipients       integer NOT NULL DEFAULT 0,
      last_error       text,
      created_at       timestamptz NOT NULL DEFAULT now(),
      sent_at          timestamptz,
      UNIQUE (subscription_id, kind, expires_at),
      FOREIGN KEY (organization_id, subscription_id)
        REFERENCES organization_subscriptions (organization_id, id)
    );
    CREATE INDEX subscription_notifications_status
      ON subscription_notifications (status, created_at);

    ALTER TABLE subscription_notifications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE subscription_notifications FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON subscription_notifications
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS subscription_notifications');
}
