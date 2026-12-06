/**
 * Migration 36: pharmacy inventory and dispensing (HMS roadmap §5, phase P4).
 *
 * - Staff roles `pharmacist` and `lab_technician` are allowed in user_role_assignments (owner
 *   decision 2026-12-06). Their permissions live in staff-access/permissions.js.
 * - `inventory_items`: a medicine (or consumable) stocked at one branch, with its sale price per unit
 *   and reorder level.
 * - `inventory_batches`: one received batch of an item, with its expiry date and quantity on hand
 *   (never below zero).
 * - `pharmacy_dispenses`: one dispense to a patient (Idempotency-Key unique per organization), with
 *   the unit price used and the bill and bill line the charge went on.
 * - `inventory_movements`: the append-only stock ledger. Every change of a batch's quantity
 *   (receive, dispense, adjust, expire, return) writes one row with the signed change and the
 *   quantity after it; rows are never edited or deleted.
 *
 * `bill_line_item_id` is a reference, not a foreign key: a line can be removed from a draft bill
 * (billing), and the ledger must keep the history of what was dispensed either way.
 */
const CURRENT_ORG = "nullif(current_setting('app.current_organization_id', true), '')::uuid";
const BYPASS = "coalesce(current_setting('app.rls_bypass', true), '') = 'on'";

const ROLES_V3 = [
  'organization_owner',
  'organization_admin',
  'clinic_manager',
  'receptionist',
  'doctor',
  'nurse',
  'hr_manager',
  'payroll_manager',
  'department_manager',
  'employee',
  'team_leader',
  'finance_manager',
];
const NEW_ROLES = ['pharmacist', 'lab_technician'];
const roleCheck = (roles) =>
  `ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check;
   ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check
     CHECK (role_key IN (${roles.map((r) => `'${r}'`).join(', ')}));`;

const NEW_TABLES = [
  'inventory_items',
  'inventory_batches',
  'pharmacy_dispenses',
  'inventory_movements',
];
const FORMS =
  "('tablet', 'capsule', 'syrup', 'suspension', 'injection', 'infusion', 'ointment', 'cream', 'drops', 'inhaler', 'powder', 'consumable', 'other')";

async function setPharmacyModule(knex, status) {
  const product = await knex('products').where({ code: 'SUNTEK_OPS' }).first('id');
  if (product) {
    await knex('product_modules')
      .where({ product_id: product.id, code: 'pharmacy' })
      .update({ status });
  }
}

export async function up(knex) {
  await knex.raw(roleCheck([...ROLES_V3, ...NEW_ROLES]));
  await knex.raw(`
    CREATE TABLE inventory_items (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id           uuid NOT NULL,
      name                text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
      generic_name        text CHECK (generic_name IS NULL OR length(generic_name) BETWEEN 2 AND 160),
      form                text NOT NULL DEFAULT 'tablet' CHECK (form IN ${FORMS}),
      strength            text CHECK (strength IS NULL OR length(strength) BETWEEN 1 AND 60),
      unit                text NOT NULL DEFAULT 'unit' CHECK (length(unit) BETWEEN 1 AND 30),
      reorder_level       integer NOT NULL DEFAULT 10 CHECK (reorder_level >= 0),
      sale_price          numeric(12, 2) NOT NULL CHECK (sale_price >= 0),
      active              boolean NOT NULL DEFAULT true,
      created_by_user_id  uuid,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
      FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE UNIQUE INDEX inventory_items_name_strength
      ON inventory_items (organization_id, branch_id, lower(name), lower(coalesce(strength, '')));

    CREATE TABLE inventory_batches (
      id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id            uuid NOT NULL,
      item_id              uuid NOT NULL,
      batch_no             text NOT NULL CHECK (batch_no ~ '^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$'),
      expiry_date          date NOT NULL,
      qty_received         integer NOT NULL CHECK (qty_received > 0),
      qty_on_hand          integer NOT NULL CHECK (qty_on_hand >= 0),
      purchase_cost        numeric(12, 2) CHECK (purchase_cost IS NULL OR purchase_cost >= 0),
      received_by_user_id  uuid,
      received_at          timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, item_id, id),
      UNIQUE (organization_id, item_id, batch_no),
      FOREIGN KEY (organization_id, branch_id, item_id)
        REFERENCES inventory_items (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, received_by_user_id) REFERENCES users (organization_id, id)
    );
    -- FEFO: the batches of an item by expiry date.
    CREATE INDEX inventory_batches_fefo
      ON inventory_batches (organization_id, item_id, expiry_date, received_at);
    CREATE INDEX inventory_batches_expiry
      ON inventory_batches (organization_id, branch_id, expiry_date) WHERE qty_on_hand > 0;

    CREATE TABLE pharmacy_dispenses (
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id       uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id             uuid NOT NULL,
      item_id               uuid NOT NULL,
      patient_id            uuid NOT NULL,
      quantity              integer NOT NULL CHECK (quantity > 0),
      unit_price            numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
      bill_id               uuid NOT NULL,
      bill_line_item_id     uuid NOT NULL,
      notes                 text CHECK (notes IS NULL OR length(notes) <= 300),
      idempotency_key       text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 100),
      dispensed_by_user_id  uuid NOT NULL,
      dispensed_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id, item_id)
        REFERENCES inventory_items (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, bill_id) REFERENCES patient_bills (organization_id, id),
      FOREIGN KEY (organization_id, dispensed_by_user_id) REFERENCES users (organization_id, id)
    );
    CREATE INDEX pharmacy_dispenses_patient
      ON pharmacy_dispenses (organization_id, patient_id, dispensed_at DESC);
    CREATE INDEX pharmacy_dispenses_branch
      ON pharmacy_dispenses (organization_id, branch_id, dispensed_at DESC);

    CREATE TABLE inventory_movements (
      id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
      branch_id          uuid NOT NULL,
      item_id            uuid NOT NULL,
      batch_id           uuid NOT NULL,
      movement_type      text NOT NULL
                           CHECK (movement_type IN ('receive', 'dispense', 'adjust', 'expire', 'return')),
      qty_change         integer NOT NULL CHECK (qty_change <> 0),
      qty_after          integer NOT NULL CHECK (qty_after >= 0),
      reason             text CHECK (reason IS NULL OR length(reason) BETWEEN 3 AND 300),
      patient_id         uuid,
      dispense_id        uuid,
      bill_line_item_id  uuid,
      idempotency_key    text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 8 AND 100),
      actor_user_id      uuid NOT NULL,
      created_at         timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, id),
      UNIQUE (organization_id, idempotency_key),
      FOREIGN KEY (organization_id, branch_id, item_id)
        REFERENCES inventory_items (organization_id, branch_id, id),
      FOREIGN KEY (organization_id, item_id, batch_id)
        REFERENCES inventory_batches (organization_id, item_id, id),
      FOREIGN KEY (organization_id, patient_id) REFERENCES patients (organization_id, id),
      FOREIGN KEY (organization_id, dispense_id) REFERENCES pharmacy_dispenses (organization_id, id),
      FOREIGN KEY (organization_id, actor_user_id) REFERENCES users (organization_id, id),
      CHECK (movement_type NOT IN ('receive', 'return') OR qty_change > 0),
      CHECK (movement_type NOT IN ('dispense', 'expire') OR qty_change < 0),
      CHECK (movement_type <> 'dispense' OR (patient_id IS NOT NULL AND dispense_id IS NOT NULL)),
      CHECK (movement_type NOT IN ('adjust', 'return') OR reason IS NOT NULL)
    );
    CREATE INDEX inventory_movements_item
      ON inventory_movements (organization_id, item_id, created_at DESC);
    CREATE INDEX inventory_movements_dispense
      ON inventory_movements (organization_id, dispense_id) WHERE dispense_id IS NOT NULL;

    -- The stock ledger and the dispense records are append-only: never edited or removed.
    CREATE FUNCTION pharmacy_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
    END
    $$;
    CREATE TRIGGER inventory_movements_immutable BEFORE UPDATE OR DELETE ON inventory_movements
      FOR EACH ROW EXECUTE FUNCTION pharmacy_append_only();
    CREATE TRIGGER pharmacy_dispenses_immutable BEFORE UPDATE OR DELETE ON pharmacy_dispenses
      FOR EACH ROW EXECUTE FUNCTION pharmacy_append_only();
  `);

  for (const table of NEW_TABLES) {
    await knex.raw(`
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON ${table}
        USING (${BYPASS} OR organization_id = ${CURRENT_ORG})
        WITH CHECK (${BYPASS} OR organization_id = ${CURRENT_ORG});
    `);
  }

  await setPharmacyModule(knex, 'active');
}

export async function down(knex) {
  // Never delete role assignments to make a rollback pass.
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
  const { rows } = await knex.raw(
    'SELECT count(*)::int AS n FROM user_role_assignments WHERE role_key = ANY(?)',
    [NEW_ROLES],
  );
  if (rows[0].n > 0) {
    throw new Error(
      `${rows[0].n} pharmacist/lab_technician role assignment(s) exist; reassign them before rolling back migration 36`,
    );
  }
  await knex.raw(roleCheck(ROLES_V3));
  await setPharmacyModule(knex, 'planned');
  await knex.raw(`
    DROP TABLE IF EXISTS inventory_movements;
    DROP TABLE IF EXISTS pharmacy_dispenses;
    DROP TABLE IF EXISTS inventory_batches;
    DROP TABLE IF EXISTS inventory_items;
    DROP FUNCTION IF EXISTS pharmacy_append_only();
  `);
}
