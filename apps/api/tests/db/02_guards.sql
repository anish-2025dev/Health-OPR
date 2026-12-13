-- pgTAP checks of the immutability and append-only guards (QA Q4). The API integration tests cover
-- these through the API; here the database itself must refuse the change, even to direct SQL.
-- Fixtures are fictional and rolled back. No real statutory rates: the rule configuration is empty.
BEGIN;
SELECT plan(14);

-- ---------------------------------------------------------------------------------------------
-- Every guard trigger exists, fires BEFORE, on the right events, with the right function
-- ---------------------------------------------------------------------------------------------
SELECT set_eq(
  $$ SELECT c.relname || ' ' || t.action_timing || ' '
            || string_agg(t.event_manipulation, ',' ORDER BY t.event_manipulation) || ' ' || p.proname
     FROM information_schema.triggers t
     JOIN pg_trigger tg ON tg.tgname = t.trigger_name
     JOIN pg_class c ON c.oid = tg.tgrelid AND c.relname = t.event_object_table
     JOIN pg_proc p ON p.oid = tg.tgfoid
     WHERE t.trigger_schema = 'public'
     GROUP BY c.relname, t.action_timing, p.proname $$,
  -- HMS P3-P7 (migrations 35-39): bills, pharmacy, diagnostics, nursing and clinical records.
  ARRAY[
    'agreement_acceptances BEFORE DELETE,UPDATE agreement_acceptances_append_only',
    'audit_logs BEFORE DELETE,UPDATE audit_logs_immutable',
    'bill_line_items BEFORE DELETE,INSERT,UPDATE bill_line_items_guard',
    'bill_payments BEFORE DELETE,UPDATE bill_payments_append_only',
    'claim_repayments BEFORE DELETE,UPDATE claim_repayments_append_only',
    'clinical_note_addenda BEFORE DELETE,INSERT,UPDATE clinical_addendum_guard',
    'clinical_notes BEFORE DELETE,UPDATE clinical_note_guard',
    'diagnostic_orders BEFORE DELETE,UPDATE diagnostic_order_final',
    'diagnostic_result_values BEFORE DELETE,INSERT,UPDATE diagnostic_result_final',
    'diagnostic_results BEFORE DELETE,INSERT,UPDATE diagnostic_result_final',
    'inventory_movements BEFORE DELETE,UPDATE pharmacy_append_only',
    'nursing_observations BEFORE DELETE,INSERT,UPDATE nursing_observation_append_only',
    -- Plan M3b (migration 42): only switchable modules take a switch; switchable stays on while used.
    'organization_module_switches BEFORE INSERT,UPDATE module_switch_requires_switchable',
    'payroll_adjustments BEFORE DELETE,INSERT,UPDATE payroll_adjustments_guard',
    'payroll_items BEFORE DELETE,INSERT,UPDATE payroll_items_guard',
    'payroll_runs BEFORE DELETE,UPDATE payroll_runs_guard',
    'pharmacy_dispenses BEFORE DELETE,UPDATE pharmacy_append_only',
    'prescription_items BEFORE DELETE,INSERT,UPDATE prescription_item_guard',
    'prescriptions BEFORE DELETE,UPDATE prescription_guard',
    'product_agreements BEFORE DELETE,UPDATE product_agreements_guard',
    'product_modules BEFORE UPDATE product_module_keep_switchable',
    'statutory_rules BEFORE DELETE,UPDATE statutory_rules_guard',
    'subscription_history BEFORE DELETE,UPDATE subscription_history_append_only',
    'tax_rules BEFORE DELETE,UPDATE tax_rules_guard'
  ],
  'the immutability and append-only triggers are all present and unchanged');

-- ---------------------------------------------------------------------------------------------
-- Behaviour on fictional rows
-- ---------------------------------------------------------------------------------------------
INSERT INTO organizations (id, name, slug)
VALUES ('00000000-0000-4000-8000-00000000a001', 'pgTAP Fictional Clinic', 'pgtap-fictional-clinic');

-- Finalized payroll is immutable (corrections go through adjustment or reversal entries).
INSERT INTO payroll_runs (id, organization_id, period_start, period_end, status) VALUES
  ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000a001',
   '2026-01-01', '2026-01-31', 'draft'),
  ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000a001',
   '2026-02-01', '2026-02-28', 'approved');

SELECT lives_ok(
  $$ UPDATE payroll_runs SET status = 'calculated' WHERE id = '00000000-0000-4000-8000-00000000b001' $$,
  'a draft payroll run can still change');
SELECT throws_ok(
  $$ UPDATE payroll_runs SET status = 'draft' WHERE id = '00000000-0000-4000-8000-00000000b002' $$,
  'P0001', 'approved payroll is immutable', 'an approved payroll run cannot be changed');
SELECT throws_ok(
  $$ DELETE FROM payroll_runs WHERE id = '00000000-0000-4000-8000-00000000b002' $$,
  'P0001', 'approved payroll is immutable', 'an approved payroll run cannot be deleted');
SELECT lives_ok(
  $$ DELETE FROM payroll_runs WHERE id = '00000000-0000-4000-8000-00000000b001' $$,
  'an unapproved payroll run can be deleted');

-- Approved statutory rules are versioned, never edited in place.
INSERT INTO statutory_rules
  (id, organization_id, rule_type, jurisdiction, effective_from, configuration_json,
   source_reference, approval_status)
VALUES
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000a001', 'epf', 'IN',
   '2026-04-01', '{}', 'pgTAP fixture, not a real rule', 'approved'),
  ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-8000-00000000a001', 'esi', 'IN',
   '2026-04-01', '{}', 'pgTAP fixture, not a real rule', 'draft');

SELECT throws_ok(
  $$ UPDATE statutory_rules SET configuration_json = '{"changed": true}'
     WHERE id = '00000000-0000-4000-8000-00000000c001' $$,
  'P0001', 'approved statutory rules are immutable; create a new version',
  'an approved statutory rule cannot be edited');
SELECT throws_ok(
  $$ UPDATE statutory_rules SET effective_from = '2026-05-01'
     WHERE id = '00000000-0000-4000-8000-00000000c001' $$,
  'P0001', 'approved statutory rules are immutable; create a new version',
  'an approved statutory rule cannot be back- or forward-dated');
SELECT lives_ok(
  $$ UPDATE statutory_rules SET effective_to = '2027-03-31'
     WHERE id = '00000000-0000-4000-8000-00000000c001' $$,
  'an approved statutory rule can still be closed with an effective_to date');
SELECT throws_ok(
  $$ DELETE FROM statutory_rules WHERE id = '00000000-0000-4000-8000-00000000c001' $$,
  'P0001', 'approved statutory rules cannot be deleted', 'an approved statutory rule cannot be deleted');
SELECT lives_ok(
  $$ DELETE FROM statutory_rules WHERE id = '00000000-0000-4000-8000-00000000c002' $$,
  'a draft statutory rule can be deleted');

-- The audit log is append-only.
INSERT INTO audit_logs (id, organization_id, action)
VALUES ('00000000-0000-4000-8000-00000000d001', '00000000-0000-4000-8000-00000000a001', 'pgtap.fixture');

SELECT throws_ok(
  $$ UPDATE audit_logs SET action = 'pgtap.changed' WHERE id = '00000000-0000-4000-8000-00000000d001' $$,
  'P0001', 'audit_logs is append-only', 'an audit log entry cannot be changed');
SELECT throws_ok(
  $$ DELETE FROM audit_logs WHERE id = '00000000-0000-4000-8000-00000000d001' $$,
  'P0001', 'audit_logs is append-only', 'an audit log entry cannot be deleted');

-- Every guard function raises; none silently returns NULL (which would skip the row instead).
SELECT is_empty(
  $$ SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname ~ '(_guard|_immutable|_append_only)$'
       AND p.prosrc !~ 'RAISE EXCEPTION' $$,
  'every guard function raises an exception');
SELECT is_empty(
  $$ SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname ~ '(_guard)$'
       AND p.prosrc !~* 'RETURN (NEW|OLD|COALESCE\(NEW, OLD\)|CASE WHEN TG_OP = ''DELETE'' THEN OLD ELSE NEW END)' $$,
  'every conditional guard returns the row it allows');

SELECT * FROM finish();
ROLLBACK;
