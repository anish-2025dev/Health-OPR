/** Patient billing and payments (HMS P3). Other modules import only from here. */
export { billingRouter } from './billing.routes.js';
export {
  addLineToOpenBill,
  removeLineBySource,
  recordPaymentInTransaction,
} from './billing.service.js';
