/**
 * Migration 22: product agreements (owner decision OD-1, 2026-11-22).
 *
 * - product_agreements (platform level, no tenant RLS): numbered versions per product, written and
 *   published only by Suntek platform admins. A published version's product, version, title and body
 *   can never change (trigger); it can only be retired. At most one published version per product.
 * - agreement_acceptances (tenant RLS, append-only): which organization owner accepted which version,
 *   when, from where, and a SHA-256 of the exact text accepted. A new published version needs a new
 *   acceptance (owner decision: re-acceptance required).
 *
 * Engineering does not write agreement text; Suntek enters it in the platform console.
 */

const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

export async function up(knex) {
  await knex.raw(`
    CREATE TABLE product_agreements (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id             uuid NOT NULL REFERENCES products (id),
      version                integer NOT NULL CHECK (version > 0),
      title                  text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
      body                   text NOT NULL CHECK (length(body) BETWEEN 20 AND 200000),
      status                 text NOT NULL DEFAULT 'draft'
                               CHECK (status IN ('draft', 'published', 'retired')),
      created_by_admin_id    uuid REFERENCES platform_admins (id),
      published_by_admin_id  uuid REFERENCES platform_admins (id),
      published_at           timestamptz,
      retired_at             timestamptz,
      created_at             timestamptz NOT NULL DEFAULT now(),
      updated_at             timestamptz NOT NULL DEFAULT now(),
      UNIQUE (product_id, version),
      CHECK (status = 'draft' OR published_at IS NOT NULL)
    );
    CREATE UNIQUE INDEX product_agreements_one_published
      ON product_agreements (product_id) WHERE status = 'published';

    CREATE FUNCTION product_agreements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        IF OLD.status <> 'draft' THEN
          RAISE EXCEPTION 'published agreements cannot be deleted';
        END IF;
        RETURN OLD;
      END IF;
      IF OLD.status <> 'draft' AND (
        NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.version IS DISTINCT FROM OLD.version
        OR NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body
        OR NEW.published_at IS DISTINCT FROM OLD.published_at
      ) THEN
        RAISE EXCEPTION 'published agreements are immutable';
      END IF;
      IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
        RAISE EXCEPTION 'retired agreements cannot be republished';
      END IF;
      IF OLD.status = 'published' AND NEW.status = 'draft' THEN
        RAISE EXCEPTION 'published agreements cannot return to draft';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER product_agreements_immutable
      BEFORE UPDATE OR DELETE ON product_agreements
      FOR EACH ROW EXECUTE FUNCTION product_agreements_guard();

    CREATE TABLE agreement_acceptances (
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id       uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      product_id            uuid NOT NULL REFERENCES products (id),
      agreement_id          uuid NOT NULL REFERENCES product_agreements (id),
      agreement_version     integer NOT NULL,
      body_sha256           text NOT NULL CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
      accepted_by_user_id   uuid NOT NULL,
      accepted_at           timestamptz NOT NULL DEFAULT now(),
      ip                    text,
      user_agent            text,
      UNIQUE (organization_id, agreement_id),
      FOREIGN KEY (organization_id, accepted_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX agreement_acceptances_org_product
      ON agreement_acceptances (organization_id, product_id, accepted_at DESC);

    CREATE FUNCTION agreement_acceptances_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'agreement_acceptances is append-only';
    END $$;
    CREATE TRIGGER agreement_acceptances_no_change
      BEFORE UPDATE OR DELETE ON agreement_acceptances
      FOR EACH ROW EXECUTE FUNCTION agreement_acceptances_append_only();

    ALTER TABLE agreement_acceptances ENABLE ROW LEVEL SECURITY;
    ALTER TABLE agreement_acceptances FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON agreement_acceptances
      USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
      WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS agreement_acceptances;
    DROP FUNCTION IF EXISTS agreement_acceptances_append_only();
    DROP TABLE IF EXISTS product_agreements;
    DROP FUNCTION IF EXISTS product_agreements_guard();
  `);
}
