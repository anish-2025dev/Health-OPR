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
  cancelBody,
  createOrderBody,
  createTestBody,
  idempotencyKey,
  listOrdersQuery,
  listTestsQuery,
  resultBody,
  updateTestBody,
} from './lab.schemas.js';
import * as service from './lab.service.js';

const idParam = (req, what) => {
  if (!isUuid(req.params.id)) throw notFound(`${what} not found`);
  return req.params.id;
};

/** Lab and radiology: test catalogue, orders, results and release (HMS P5). Suntek-OPR gate. */
export function labRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.LAB_READ);
  const manage = requirePermission(P.LAB_MANAGE);
  const order = requirePermission(P.LAB_ORDER);
  const processing = requirePermission(P.LAB_PROCESS);
  const release = requirePermission(P.LAB_RELEASE);

  // ------------------------------------------------------------------------------ catalogue
  router.get('/tests', read, async (req, res) => {
    const query = validate(listTestsQuery, req.query);
    res.json({ data: await service.listTests(db, req.auth, query) });
  });
  router.post('/tests', manage, async (req, res) => {
    const body = validate(createTestBody, req.body);
    res.status(201).json(await service.createTest(db, req.auth, auditContext(req), body));
  });
  router.get('/tests/:id', read, async (req, res) => {
    res.json(await service.getTest(db, req.auth, idParam(req, 'Test')));
  });
  router.patch('/tests/:id', manage, async (req, res) => {
    const id = idParam(req, 'Test');
    const body = validate(updateTestBody, req.body);
    res.json(await service.updateTest(db, req.auth, auditContext(req), id, body));
  });

  // --------------------------------------------------------------------------------- orders
  router.get('/orders', read, async (req, res) => {
    const query = validate(listOrdersQuery, req.query);
    res.json(await service.listOrders(db, req.auth, query));
  });
  router.post('/orders', order, async (req, res) => {
    const body = validate(createOrderBody, req.body);
    const key = idempotencyKey(req);
    const { orders, replayed } = await service.createOrders(
      db,
      req.auth,
      auditContext(req),
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json({ data: orders });
  });
  router.get('/orders/:id', read, async (req, res) => {
    res.json(await service.getOrder(db, req.auth, idParam(req, 'Order')));
  });
  router.post('/orders/:id/cancel', order, async (req, res) => {
    const id = idParam(req, 'Order');
    const body = validate(cancelBody, req.body);
    res.json(await service.cancelOrder(db, req.auth, auditContext(req), id, body));
  });

  // ----------------------------------------------------------------------------- processing
  router.post('/orders/:id/collect', processing, async (req, res) => {
    const id = idParam(req, 'Order');
    res.json(await service.collectSample(db, req.auth, auditContext(req), id));
  });
  router.post('/orders/:id/start', processing, async (req, res) => {
    const id = idParam(req, 'Order');
    res.json(await service.startOrder(db, req.auth, auditContext(req), id));
  });
  router.put('/orders/:id/result', processing, async (req, res) => {
    const id = idParam(req, 'Order');
    const body = validate(resultBody, req.body);
    res.json(await service.enterResult(db, req.auth, auditContext(req), id, body));
  });
  router.post('/orders/:id/release', release, async (req, res) => {
    const id = idParam(req, 'Order');
    res.json(await service.releaseOrder(db, req.auth, auditContext(req), id));
  });

  return router;
}
