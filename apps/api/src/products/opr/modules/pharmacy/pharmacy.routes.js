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
  adjustBody,
  alertsQuery,
  createItemBody,
  dispenseBody,
  expireBody,
  idempotencyKey,
  listDispensesQuery,
  listItemsQuery,
  listMovementsQuery,
  receiveBody,
  returnBody,
  updateItemBody,
} from './pharmacy.schemas.js';
import * as service from './pharmacy.service.js';

const idParam = (req, name, what) => {
  if (!isUuid(req.params[name])) throw notFound(`${what} not found`);
  return req.params[name];
};

/** Pharmacy items, batches, stock ledger and dispensing (HMS P4). Under the Suntek-OPR gate. */
export function pharmacyRouter({ db }) {
  const router = Router();
  const read = requirePermission(P.PHARMACY_READ);
  const manage = requirePermission(P.PHARMACY_MANAGE);
  const dispense = requirePermission(P.PHARMACY_DISPENSE);

  // ---------------------------------------------------------------------------------- items
  router.get('/items', read, async (req, res) => {
    const query = validate(listItemsQuery, req.query);
    res.json({ data: await service.listItems(db, req.auth, query) });
  });
  router.post('/items', manage, async (req, res) => {
    const body = validate(createItemBody, req.body);
    res.status(201).json(await service.createItem(db, req.auth, auditContext(req), body));
  });
  router.get('/items/:id', read, async (req, res) => {
    res.json(await service.getItem(db, req.auth, idParam(req, 'id', 'Item')));
  });
  router.patch('/items/:id', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Item');
    const body = validate(updateItemBody, req.body);
    res.json(await service.updateItem(db, req.auth, auditContext(req), id, body));
  });
  router.get('/items/:id/movements', read, async (req, res) => {
    const id = idParam(req, 'id', 'Item');
    const query = validate(listMovementsQuery, req.query);
    res.json({ data: await service.listMovements(db, req.auth, id, query) });
  });

  // ---------------------------------------------------------------------------------- stock
  router.post('/items/:id/batches', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Item');
    const body = validate(receiveBody, req.body);
    const key = idempotencyKey(req);
    const { replayed, ...result } = await service.receiveStock(
      db,
      req.auth,
      auditContext(req),
      id,
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(result);
  });
  router.post('/batches/:id/adjust', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Batch');
    const body = validate(adjustBody, req.body);
    const key = idempotencyKey(req);
    const { item } = await service.adjustBatch(db, req.auth, auditContext(req), id, body, key);
    res.json(item);
  });
  router.post('/batches/:id/expire', manage, async (req, res) => {
    const id = idParam(req, 'id', 'Batch');
    const body = validate(expireBody, req.body ?? {});
    const key = idempotencyKey(req);
    const { item } = await service.expireBatch(db, req.auth, auditContext(req), id, body, key);
    res.json(item);
  });

  // ----------------------------------------------------------------------------- dispensing
  router.get('/dispenses', read, async (req, res) => {
    const query = validate(listDispensesQuery, req.query);
    res.json({ data: await service.listDispenses(db, req.auth, query) });
  });
  router.post('/dispenses', dispense, async (req, res) => {
    const body = validate(dispenseBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { dispense: result, replayed } = await service.dispense(
      db,
      req.auth,
      auditContext(req),
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(result);
  });
  router.post('/returns', manage, async (req, res) => {
    const body = validate(returnBody, req.body);
    const key = idempotencyKey(req, { required: true });
    const { movement, replayed } = await service.returnStock(
      db,
      req.auth,
      auditContext(req),
      body,
      key,
    );
    res.status(replayed ? 200 : 201).json(movement);
  });

  // --------------------------------------------------------------------------------- alerts
  router.get('/alerts', read, async (req, res) => {
    const query = validate(alertsQuery, req.query);
    res.json(await service.alerts(db, req.auth, query));
  });

  return router;
}
