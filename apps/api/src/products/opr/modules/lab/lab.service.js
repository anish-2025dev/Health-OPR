import { randomUUID } from 'node:crypto';
import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { addLineToOpenBill, removeLineBySource } from '../billing/index.js';
import { PERMISSIONS as P } from '../../../../shared/staff-access/permissions.js';
import * as repo from './lab.repository.js';
import {
  allowedActions,
  evaluateValues,
  isAbnormal,
  nextStatus,
  refusal,
  sameOrderRequest,
} from './lab.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
/** A test with no branch is offered everywhere; one with a branch only there. */
const testInScope = (auth, test) => test.branch_id === null || inBranchScope(auth, test.branch_id);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');
// Result values, findings and abnormal flags are clinical: lab, doctors, nurses and managers only.
// The front desk orders tests and follows their status (like ipd.notes, HMS P2).
const canSeeResults = (auth) => auth.permissions.has(P.LAB_RESULTS);
const sourceRef = (orderId) => `diagnostic_order:${orderId}`;

function translateUnique(err) {
  if (err.code !== '23505') return err;
  const c = err.constraint ?? '';
  if (c === 'diagnostic_tests_code') {
    return conflict('TEST_CODE_EXISTS', 'Another test already has this code');
  }
  if (c === 'diagnostic_test_parameters_name') {
    return conflict('PARAMETER_EXISTS', 'Two parameters have the same name');
  }
  if (/idempotency_key/.test(c)) return keyReused();
  return err;
}

// ------------------------------------------------------------------------------ presenters
const presentParameter = (p) => ({
  id: p.id,
  position: p.position,
  name: p.name,
  unit: p.unit,
  valueType: p.value_type,
  refLow: p.ref_low,
  refHigh: p.ref_high,
  refText: p.ref_text,
});

const presentTest = (t, params = []) => ({
  id: t.id,
  code: t.code,
  name: t.name,
  kind: t.kind,
  sampleType: t.sample_type,
  modality: t.modality,
  description: t.description,
  price: t.price,
  active: t.active,
  branch: t.branch_id ? { id: t.branch_id, name: t.branch_name ?? null } : null,
  parameters: params.filter((p) => p.test_id === t.id).map(presentParameter),
});

const presentValue = (v) => ({
  parameterId: v.parameter_id,
  name: v.name,
  unit: v.unit,
  refLow: v.ref_low,
  refHigh: v.ref_high,
  refText: v.ref_text,
  value: v.value_text,
  flag: v.flag,
  abnormal: isAbnormal(v.flag),
});

function presentOrder(auth, o, result) {
  const clinical = canSeeResults(auth);
  return {
    id: o.id,
    kind: o.kind,
    status: o.status,
    priority: o.priority,
    price: o.price,
    test: {
      id: o.test_id,
      code: o.test_code,
      name: o.test_name,
      sampleType: o.sample_type,
      modality: o.modality,
    },
    patient: { id: o.patient_id, fullName: o.patient_name, patientNumber: o.patient_number },
    branch: { id: o.branch_id, name: o.branch_name },
    encounterId: o.encounter_id,
    admissionId: o.admission_id,
    orderedBy: o.ordered_by_name ?? null,
    orderedAt: o.ordered_at,
    sampleCollectedBy: o.sample_collected_by_name ?? null,
    sampleCollectedAt: o.sample_collected_at,
    startedAt: o.started_at,
    resultedAt: o.resulted_at,
    releasedBy: o.released_by_name ?? null,
    releasedAt: o.released_at,
    cancelledBy: o.cancelled_by_name ?? null,
    cancelledAt: o.cancelled_at,
    cancelReason: o.cancel_reason,
    bill: {
      id: o.bill_id,
      billNumber: o.bill_number,
      status: o.bill_status,
      lineId: o.bill_line_item_id,
      // Null when the line was removed (order cancelled while the bill was a draft).
      lineTotal: o.line_id ? o.line_total : null,
    },
    actions: allowedActions(o.kind, o.status),
    hasResult: Boolean(o.result_id),
    // Clinical content: omitted (not just empty) for staff without lab.results.
    abnormalCount: clinical ? Number(o.abnormal_count ?? 0) : undefined,
    result: clinical ? (result ?? undefined) : undefined,
  };
}

async function resultOf(trx, org, orderId) {
  const r = await repo.findResult(trx, org, orderId);
  if (!r) return null;
  const values = await repo.listValues(trx, org, orderId);
  return {
    values: values.map(presentValue),
    findings: r.findings,
    impression: r.impression,
    comment: r.comment,
    enteredBy: r.entered_by_name ?? null,
    enteredAt: r.updated_at,
  };
}

async function orderDetail(trx, auth, id) {
  const org = auth.organizationId;
  const o = await repo.findOrderView(trx, org, id);
  const result = canSeeResults(auth) ? await resultOf(trx, org, id) : undefined;
  return presentOrder(auth, o, result);
}

// ------------------------------------------------------------------------------- catalogue
async function testDetail(trx, org, id) {
  const t = await repo.findTestView(trx, org, id);
  return presentTest(t, await repo.listParameters(trx, org, [id]));
}

export async function listTests(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const tests = await repo.listTests(trx, org, query, auth.branchIds);
    const labIds = tests.filter((t) => t.kind === 'lab').map((t) => t.id);
    const params = labIds.length ? await repo.listParameters(trx, org, labIds) : [];
    return tests.map((t) => presentTest(t, params));
  });
}

export async function getTest(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const test = await repo.findTest(trx, org, id);
    if (!test || !testInScope(auth, test)) throw notFound('Test not found');
    return testDetail(trx, org, id);
  });
}

const parameterRows = (org, testId, list) =>
  list.map((p, i) => ({
    organization_id: org,
    test_id: testId,
    position: i + 1,
    name: p.name,
    unit: p.unit ?? null,
    value_type: p.valueType,
    ref_low: p.refLow ?? null,
    ref_high: p.refHigh ?? null,
    ref_text: p.refText ?? null,
  }));

export async function createTest(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const branchId = body.branchId ?? null;
    if (branchId === null && auth.branchIds !== null) {
      throw invalid('Choose your branch: only organization-wide staff add tests for every branch');
    }
    if (branchId !== null) {
      const branch = await repo.findBranch(trx, org, branchId);
      if (!branch || !inBranchScope(auth, branchId)) throw invalid('Unknown branch');
    }
    let test;
    try {
      test = await repo.insertTest(trx, {
        organization_id: org,
        branch_id: branchId,
        code: body.code,
        name: body.name,
        kind: body.kind,
        sample_type: body.kind === 'lab' ? (body.sampleType ?? null) : null,
        modality: body.kind === 'radiology' ? (body.modality ?? null) : null,
        description: body.description ?? null,
        price: body.price,
        created_by_user_id: auth.userId,
      });
      await repo.insertParameters(trx, parameterRows(org, test.id, body.parameters));
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'lab.test_created',
      entityType: 'diagnostic_test',
      entityId: test.id,
      metadata: { code: test.code, name: test.name, kind: test.kind, price: test.price },
    });
    return testDetail(trx, org, test.id);
  });
}

const TEST_FIELDS = {
  name: 'name',
  sampleType: 'sample_type',
  modality: 'modality',
  description: 'description',
  price: 'price',
  active: 'active',
};

/**
 * Changes a test. A new price applies to later orders (billed lines keep theirs); new parameters
 * apply to results entered later (entered values keep a snapshot of name, unit and range).
 */
export async function updateTest(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const test = await repo.findTest(trx, org, id, { lock: true });
    if (!test || !testInScope(auth, test)) throw notFound('Test not found');
    if (test.branch_id === null && auth.branchIds !== null) {
      throw conflict(
        'TEST_ORG_WIDE',
        'This test is offered at every branch; only organization-wide staff change it',
      );
    }
    if (test.kind === 'radiology' && (body.sampleType || body.parameters?.length)) {
      throw invalid('A radiology test has no sample type or result parameters');
    }
    if (test.kind === 'lab' && body.modality) throw invalid('Only radiology tests have a modality');
    const patch = {};
    const changes = {};
    for (const [key, column] of Object.entries(TEST_FIELDS)) {
      if (body[key] === undefined || body[key] === test[column]) continue;
      patch[column] = body[key];
      changes[key] = { from: test[column], to: body[key] };
    }
    try {
      if (Object.keys(patch).length) await repo.updateTest(trx, org, id, patch);
      if (body.parameters) {
        await repo.deleteParameters(trx, org, id);
        await repo.insertParameters(trx, parameterRows(org, id, body.parameters));
        changes.parameters = body.parameters.map((p) => p.name);
      }
    } catch (err) {
      throw translateUnique(err);
    }
    if (Object.keys(changes).length) {
      await recordAudit(trx, {
        ...audit,
        action: 'lab.test_updated',
        entityType: 'diagnostic_test',
        entityId: id,
        metadata: { changes },
      });
    }
    return testDetail(trx, org, id);
  });
}

// ---------------------------------------------------------------------------------- orders
export async function listOrders(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rows = await repo.listOrders(trx, org, query, auth.branchIds);
    const counts = await repo.countByStatus(trx, org, query, auth.branchIds);
    return {
      data: rows.map((o) => presentOrder(auth, o)),
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    };
  });
}

export async function getOrder(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const order = await repo.findOrder(trx, org, id);
    if (!order || !inBranchScope(auth, order.branch_id)) throw notFound('Order not found');
    return orderDetail(trx, auth, id);
  });
}

/** Where the order is placed: the admission's or encounter's branch, or the one chosen. */
async function placeOf(trx, auth, body) {
  const org = auth.organizationId;
  let branchId = body.branchId ?? null;
  let encounterId = body.encounterId ?? null;
  const admissionId = body.admissionId ?? null;
  if (admissionId) {
    const a = await repo.findAdmission(trx, org, admissionId);
    if (!a || a.patient_id !== body.patientId) throw invalid('Unknown admission for this patient');
    if (branchId && branchId !== a.branch_id) {
      throw invalid('The admission is at another branch');
    }
    if (encounterId && encounterId !== a.encounter_id) {
      throw invalid('The admission belongs to another visit');
    }
    branchId = a.branch_id;
    encounterId = a.encounter_id;
  }
  if (encounterId) {
    const e = await repo.findEncounter(trx, org, encounterId);
    if (!e || e.patient_id !== body.patientId) throw invalid('Unknown visit for this patient');
    if (branchId && branchId !== e.branch_id) throw invalid('The visit is at another branch');
    branchId = e.branch_id;
  }
  if (!branchId) throw invalid('Choose the branch the tests are done at');
  const branch = await repo.findBranch(trx, org, branchId);
  if (!branch || !inBranchScope(auth, branchId)) throw invalid('Unknown branch');
  return { branchId, encounterId, admissionId };
}

/**
 * Orders tests for a patient in ONE transaction (doctor, receptionist or manager):
 *  1. serialize on the Idempotency-Key; a retry (even a parallel one) returns the first orders;
 *  2. check the patient, the visit/admission and the branch, and that every test is active and
 *     offered at that branch;
 *  3. per test: add a `diagnostic` line (with its tax rule) to the patient's open bill at the
 *     branch, opening one if needed (owner decision 2026-12-06), and write the order. A missing
 *     tax rule is 422 and nothing is ordered or billed.
 */
export async function createOrders(db, auth, audit, body, key) {
  const org = auth.organizationId;
  const expected = { patientId: body.patientId, testIds: body.testIds, userId: auth.userId };
  return withTenant(db, org, async (trx) => {
    await repo.lockOrderKey(trx, org, key);
    const earlier = await repo.findOrdersByKey(trx, org, key);
    if (earlier.length) {
      if (!sameOrderRequest(earlier, expected)) throw keyReused();
      return {
        orders: await ordersView(
          trx,
          auth,
          earlier.map((o) => o.id),
        ),
        replayed: true,
      };
    }
    const patient = await repo.findPatient(trx, org, body.patientId);
    if (!patient) throw notFound('Patient not found');
    if (patient.status !== 'active') {
      throw conflict('PATIENT_INACTIVE', 'This patient record is not active');
    }
    const place = await placeOf(trx, auth, body);
    const tests = await repo.findTests(trx, org, body.testIds);
    for (const id of body.testIds) {
      const t = tests.find((x) => x.id === id);
      if (!t || (t.branch_id !== null && t.branch_id !== place.branchId)) {
        throw invalid('A chosen test is not offered at this branch');
      }
      if (!t.active) throw conflict('TEST_INACTIVE', `${t.name} is switched off`);
    }
    const ids = [];
    for (const testId of body.testIds) {
      const test = tests.find((x) => x.id === testId);
      const id = randomUUID();
      const charge = await addLineToOpenBill(trx, {
        organizationId: org,
        branchId: place.branchId,
        patientId: body.patientId,
        category: 'diagnostic',
        description: test.name.slice(0, 200),
        qty: '1',
        unitPrice: test.price,
        actorUserId: auth.userId,
        sourceRef: sourceRef(id),
      });
      try {
        await repo.insertOrder(trx, {
          id,
          organization_id: org,
          branch_id: place.branchId,
          patient_id: body.patientId,
          encounter_id: place.encounterId,
          admission_id: place.admissionId,
          test_id: test.id,
          kind: test.kind,
          price: test.price,
          priority: body.priority,
          ordered_by_user_id: auth.userId,
          idempotency_key: key,
          bill_id: charge.billId,
          bill_line_item_id: charge.lineId,
        });
      } catch (err) {
        throw translateUnique(err);
      }
      await recordAudit(trx, {
        ...audit,
        action: 'lab.ordered',
        entityType: 'diagnostic_order',
        entityId: id,
        metadata: {
          patientId: body.patientId,
          testId: test.id,
          code: test.code,
          priority: body.priority,
          billId: charge.billId,
          billLineId: charge.lineId,
        },
      });
      ids.push(id);
    }
    return { orders: await ordersView(trx, auth, ids), replayed: false };
  });
}

async function ordersView(trx, auth, ids) {
  const rows = await repo.findOrderViews(trx, auth.organizationId, ids);
  return rows.map((o) => presentOrder(auth, o));
}

/** Locks the order and checks that `action` is allowed now (409 INVALID_TRANSITION otherwise). */
async function loadForAction(trx, auth, id, action) {
  const order = await repo.findOrder(trx, auth.organizationId, id, { lock: true });
  if (!order || !inBranchScope(auth, order.branch_id)) throw notFound('Order not found');
  const to = nextStatus(order.kind, order.status, action);
  if (!to) {
    throw conflict('INVALID_TRANSITION', refusal(order.kind, order.status, action), {
      details: { status: order.status, action },
    });
  }
  return { order, to };
}

async function transition(db, auth, audit, id, action, patchOf, auditAction) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const { order, to } = await loadForAction(trx, auth, id, action);
    await repo.updateOrder(trx, org, id, { status: to, ...patchOf(order) });
    await recordAudit(trx, {
      ...audit,
      action: auditAction,
      entityType: 'diagnostic_order',
      entityId: id,
      metadata: { from: order.status, to },
    });
    return orderDetail(trx, auth, id);
  });
}

export const collectSample = (db, auth, audit, id) =>
  transition(
    db,
    auth,
    audit,
    id,
    'collect',
    () => ({ sample_collected_at: new Date(), sample_collected_by_user_id: auth.userId }),
    'lab.sample_collected',
  );

export const startOrder = (db, auth, audit, id) =>
  transition(db, auth, audit, id, 'start', () => ({ started_at: new Date() }), 'lab.started');

export const releaseOrder = (db, auth, audit, id) =>
  transition(
    db,
    auth,
    audit,
    id,
    'release',
    () => ({ released_at: new Date(), released_by_user_id: auth.userId }),
    'lab.released',
  );

/**
 * Enters (or corrects, until released) the result. Lab: a value for every parameter of the test;
 * numeric values are flagged low/high/normal from the range. Radiology: findings and impression.
 */
export async function enterResult(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const { order, to } = await loadForAction(trx, auth, id, 'result');
    let values = [];
    if (order.kind === 'lab') {
      if (body.findings || body.impression) {
        throw invalid('Lab results are values per parameter; findings belong to radiology');
      }
      const params = await repo.listParameters(trx, org, [order.test_id]);
      if (!params.length && !body.comment) {
        throw invalid('This test has no parameters; write the result as a comment');
      }
      const checked = evaluateValues(params, body.values ?? []);
      if (checked.error) throw invalid(checked.error);
      values = checked.rows;
    } else {
      if (body.values?.length) throw invalid('A radiology report has findings, not values');
      if (!body.findings || !body.impression) {
        throw invalid('Write both the findings and the impression');
      }
    }
    await repo.upsertResult(trx, {
      organization_id: org,
      order_id: id,
      findings: order.kind === 'radiology' ? body.findings : null,
      impression: order.kind === 'radiology' ? body.impression : null,
      comment: body.comment ?? null,
      entered_by_user_id: auth.userId,
      updated_at: new Date(),
    });
    await repo.deleteValues(trx, org, id);
    await repo.insertValues(
      trx,
      values.map((v) => ({
        organization_id: org,
        order_id: id,
        parameter_id: v.parameter.id,
        position: v.parameter.position,
        name: v.parameter.name,
        unit: v.parameter.unit,
        ref_low: v.parameter.ref_low,
        ref_high: v.parameter.ref_high,
        ref_text: v.parameter.ref_text,
        value_text: v.valueText,
        value_numeric: v.valueNumeric,
        flag: v.flag,
      })),
    );
    await repo.updateOrder(trx, org, id, { status: to, resulted_at: new Date() });
    await recordAudit(trx, {
      ...audit,
      action: order.status === 'resulted' ? 'lab.result_corrected' : 'lab.result_entered',
      entityType: 'diagnostic_order',
      entityId: id,
      // No values in the audit log: they are clinical data.
      metadata: {
        values: values.length,
        abnormal: values.filter((v) => isAbnormal(v.flag)).length,
      },
    });
    return orderDetail(trx, auth, id);
  });
}

/**
 * Cancels an order before its sample is collected (or its scan started). Its charge is removed
 * when the bill is still a draft; on a finalized or paid bill the line stays (bills never change
 * once final) and the answer says so, for the front desk to settle through billing.
 */
export async function cancelOrder(db, auth, audit, id, { reason }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const { order, to } = await loadForAction(trx, auth, id, 'cancel');
    const bill = await removeLineBySource(trx, {
      organizationId: org,
      sourceRef: sourceRef(id),
      actorUserId: auth.userId,
      reason: `Lab order cancelled: ${reason}`,
    });
    await repo.updateOrder(trx, org, id, {
      status: to,
      cancelled_at: new Date(),
      cancelled_by_user_id: auth.userId,
      cancel_reason: reason,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'lab.cancelled',
      entityType: 'diagnostic_order',
      entityId: id,
      reason,
      metadata: {
        from: order.status,
        billId: bill.billId,
        billLineRemoved: bill.removed,
        billStatus: bill.billStatus,
      },
    });
    return {
      ...(await orderDetail(trx, auth, id)),
      billing: {
        lineRemoved: bill.removed,
        billNumber: bill.billNumber,
        billStatus: bill.billStatus,
        note: bill.removed
          ? 'The charge was removed from the draft bill.'
          : bill.billId
            ? `Bill ${bill.billNumber} is ${bill.billStatus}; the charge stays on it. Settle it through billing.`
            : 'No charge was on a bill.',
      },
    };
  });
}
