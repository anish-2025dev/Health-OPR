import { Router } from 'express';
import { validate } from '../../../../core/validate.js';
import { isUuid } from '../../../../core/db.js';
import { notFound } from '../../../../core/errors.js';
import { auditContext } from '../../../../shared/audit/index.js';
import {
  PERMISSIONS as P,
  requirePermission,
} from '../../../../shared/staff-access/permissions.js';
import {
  addLineBody,
  applyDepositBody,
  billingSummaryQuery,
  cancelBody,
  createBillBody,
  createTaxRuleBody,
  depositBody,
  depositsQuery,
  endTaxRuleBody,
  idempotencyKey,
  listBillsQuery,
  listTaxRulesQuery,
  paymentBody,
  refundBody,
} from './billing.schemas.js';
import * as service from './billing.service.js';

const idParam = (req, name, what) => {
  if (!isUuid(req.params[name])) throw notFound(`${what} not found`);
  return req.params[name];
};

/** Patient bills, lines, payments and GST rules as data (HMS P3). Under the Suntek-OPR gate. */
export function billingRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.BILLING_READ);
  const manage = requirePermission(P.BILLING_MANAGE);
  const pay = requirePermission(P.BILLING_PAY);
  const refund = requirePermission(P.BILLING_REFUND);
  const taxManage = requirePermission(P.TAX_RULES_MANAGE);

  router.get('/summary', read, async (req, res) => {
    const query = validate(billingSummaryQuery, req.query);
    res.json(await service.getSummary(db, req.auth, query));
  });

  // ------------------------------------------------------------------------------ deposits
  router.get('/deposits', read, async (req, res) => {
    const query = validate(depositsQuery, req.query);
    res.json({ data: await service.listDeposits(db, req.auth, query) });
  });
  router.post('/deposits', pay, async (req, res) => {
    const body = validate(depositBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { entry, replayed } = await service.recordDeposit(
      db,
      req.auth,
      auditContext(req),
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(entry);
  });
  router.post('/deposits/:patientId/apply', pay, async (req, res) => {
    const patientId = idParam(req, 'patientId', 'Patient');
    const body = validate(applyDepositBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { bill, replayed } = await service.applyDeposit(
      db,
      req.auth,
      auditContext(req),
      patientId,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(bill);
  });

  // ------------------------------------------------------------------------------ tax rules
  router.get('/tax-rules', read, async (req, res) => {
    const query = validate(listTaxRulesQuery, req.query);
    res.json({ data: await service.listTaxRules(db, req.auth, query) });
  });
  router.post('/tax-rules', taxManage, async (req, res) => {
    const body = validate(createTaxRuleBody, req.body);
    res.status(201).json(await service.createTaxRule(db, req.auth, auditContext(req), body));
  });
  router.post('/tax-rules/:id/approve', taxManage, async (req, res) => {
    const id = idParam(req, 'id', 'Tax rule');
    res.json(await service.approveTaxRule(db, req.auth, auditContext(req), id));
  });
  router.post('/tax-rules/:id/end', taxManage, async (req, res) => {
    const id = idParam(req, 'id', 'Tax rule');
    const body = validate(endTaxRuleBody, req.body);
    res.json(await service.endTaxRule(db, req.auth, auditContext(req), id, body));
  });
  router.delete('/tax-rules/:id', taxManage, async (req, res) => {
    const id = idParam(req, 'id', 'Tax rule');
    await service.deleteTaxRule(db, req.auth, auditContext(req), id);
    res.status(204).end();
  });

  // ---------------------------------------------------------------------------------- bills
  router.get('/bills', read, async (req, res) => {
    const query = validate(listBillsQuery, req.query);
    res.json({ data: await service.listBills(db, req.auth, query) });
  });
  router.post('/bills', manage, async (req, res) => {
    const body = validate(createBillBody, req.body);
    res.status(201).json(await service.createBill(db, req.auth, auditContext(req), body));
  });
  router.get('/bills/:id', read, async (req, res) => {
    res.json(await service.getBill(db, req.auth, idParam(req, 'id', 'Bill')));
  });
  router.post('/bills/:id/lines', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    const body = validate(addLineBody, req.body);
    res.status(201).json(await service.addLine(db, req.auth, auditContext(req), id, body));
  });
  router.delete('/bills/:id/lines/:lineId', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    const lineId = idParam(req, 'lineId', 'Line');
    res.json(await service.removeLine(db, req.auth, auditContext(req), id, lineId));
  });
  router.post('/bills/:id/finalize', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    res.json(await service.finalizeBill(db, req.auth, auditContext(req), id));
  });
  router.post('/bills/:id/cancel', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    const body = validate(cancelBody, req.body);
    res.json(await service.cancelBill(db, req.auth, auditContext(req), id, body));
  });
  router.post('/bills/:id/payments', pay, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    const body = validate(paymentBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { replayed, ...result } = await service.recordPayment(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(result);
  });
  router.post('/bills/:id/refunds', refund, async (req, res) => {
    const id = idParam(req, 'id', 'Bill');
    const body = validate(refundBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { replayed, ...result } = await service.recordRefund(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(result);
  });

  return router;
}
