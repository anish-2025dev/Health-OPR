/**
 * Migration 42: module switches point at the module catalog (multi-product plan M3b, decision 15).
 *
 * - `product_modules.switchable`: whether a hospital's module needs a Suntek switch before use
 *   (owner decision D1). Set for the OPR modules `nursing` and `clinical`, which migration 40 named
 *   in a CHECK list. `UNIQUE (product_id, code)` already exists (migration 21).
 * - `organization_module_switches.product_id NOT NULL`, filled from the existing rows (both gated
 *   modules are OPR modules). A row whose module is not an OPR module stops the migration before
 *   any change. The CHECK list is replaced by a foreign key `(product_id, module_code)` to
 *   `product_modules (product_id, code)`, with no cascade. **No row still means off.**
 * - A trigger refuses a switch row for a module that is not `switchable`, and another refuses
 *   turning `switchable` off while any organization has that module switched on. That check reads
 *   every organization's switches, so it only runs in system mode (`app.rls_bypass`).
 *
 * `down` keeps every switch row: it refuses to run if a row names a module outside the migration-40
 * list.
 */
const OPR = 'SUNTEK_OPS';
const SWITCHABLE = ['nursing', 'clinical'];
const list = (keys) => keys.map((k) => `'${k}'`).join(', ');

/** Fail fast instead of holding the API down behind a lock; see all tenants' rows. */
async function prepare(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");
  await knex.raw("SET LOCAL statement_timeout = '60s'");
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
}

export async function up(knex) {
  await prepare(knex);

  const product = await knex('products').where({ code: OPR }).first('id');
  if (!product) throw new Error(`Product ${OPR} is missing; migration 42 changed nothing`);
  const modules = await knex('product_modules')
    .where({ product_id: product.id })
    .whereIn('code', SWITCHABLE)
    .pluck('code');
  const missing = SWITCHABLE.filter((c) => !modules.includes(c));
  if (missing.length > 0) {
    throw new Error(`OPR modules missing: ${missing.join(', ')}; migration 42 changed nothing`);
  }
  const orphans = await knex('organization_module_switches as s')
    .whereNotExists(
      knex('product_modules as m')
        .where('m.product_id', product.id)
        .whereRaw('m.code = s.module_code'),
    )
    .select('s.organization_id', 's.module_code');
  if (orphans.length > 0) {
    throw new Error(
      `${orphans.length} module switch row(s) name no OPR module (${[
        ...new Set(orphans.map((o) => o.module_code)),
      ].join(', ')}); migration 42 changed nothing`,
    );
  }

  await knex.raw(`
    ALTER TABLE product_modules ADD COLUMN switchable boolean NOT NULL DEFAULT false;
    UPDATE product_modules SET switchable = true
      WHERE product_id = '${product.id}' AND code IN (${list(SWITCHABLE)});

    ALTER TABLE organization_module_switches ADD COLUMN product_id uuid;
    UPDATE organization_module_switches SET product_id = '${product.id}';
    ALTER TABLE organization_module_switches ALTER COLUMN product_id SET NOT NULL;
    ALTER TABLE organization_module_switches
      DROP CONSTRAINT organization_module_switches_module_code_check;
    ALTER TABLE organization_module_switches ADD CONSTRAINT organization_module_switches_module_fkey
      FOREIGN KEY (product_id, module_code) REFERENCES product_modules (product_id, code) NOT VALID;
    ALTER TABLE organization_module_switches
      VALIDATE CONSTRAINT organization_module_switches_module_fkey;
    CREATE INDEX organization_module_switches_module_idx
      ON organization_module_switches (product_id, module_code);

    CREATE FUNCTION module_switch_requires_switchable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM product_modules
                     WHERE product_id = NEW.product_id AND code = NEW.module_code AND switchable) THEN
        RAISE EXCEPTION 'module % has no per-hospital switch', NEW.module_code
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER organization_module_switches_switchable
      BEFORE INSERT OR UPDATE OF product_id, module_code ON organization_module_switches
      FOR EACH ROW EXECUTE FUNCTION module_switch_requires_switchable();

    CREATE FUNCTION product_module_keep_switchable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF coalesce(current_setting('app.rls_bypass', true), '') <> 'on' THEN
        RAISE EXCEPTION 'switchable is changed only in system mode'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF EXISTS (SELECT 1 FROM organization_module_switches
                 WHERE product_id = OLD.product_id AND module_code = OLD.code AND enabled) THEN
        RAISE EXCEPTION 'module % is switched on for a hospital; switch it off first', OLD.code
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER product_modules_keep_switchable
      BEFORE UPDATE OF switchable ON product_modules
      FOR EACH ROW WHEN (OLD.switchable AND NOT NEW.switchable)
      EXECUTE FUNCTION product_module_keep_switchable();
  `);
}

export async function down(knex) {
  await prepare(knex);
  // Never delete switch rows to make a rollback pass.
  const outside = await knex.raw(
    `SELECT DISTINCT module_code FROM organization_module_switches
     WHERE module_code NOT IN (${list(SWITCHABLE)})`,
  );
  if (outside.rows.length > 0) {
    throw new Error(
      `Switch rows for modules outside the migration-40 list exist (${outside.rows
        .map((r) => r.module_code)
        .join(', ')}); migration 42 is forward-only now`,
    );
  }
  await knex.raw(`
    DROP TRIGGER product_modules_keep_switchable ON product_modules;
    DROP FUNCTION product_module_keep_switchable();
    DROP TRIGGER organization_module_switches_switchable ON organization_module_switches;
    DROP FUNCTION module_switch_requires_switchable();
    DROP INDEX organization_module_switches_module_idx;
    ALTER TABLE organization_module_switches DROP CONSTRAINT organization_module_switches_module_fkey;
    ALTER TABLE organization_module_switches ADD CONSTRAINT organization_module_switches_module_code_check
      CHECK (module_code IN (${list(SWITCHABLE)}));
    ALTER TABLE organization_module_switches DROP COLUMN product_id;
    ALTER TABLE product_modules DROP COLUMN switchable;
  `);
}
