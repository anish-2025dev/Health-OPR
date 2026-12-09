/** Pharmacy inventory and dispensing (HMS P4). Other modules import only from here. */
export { pharmacyRouter } from './pharmacy.routes.js';
/** Days ahead a batch counts as "expiring soon" (the pharmacy alerts' default window). */
export { DEFAULT_EXPIRY_DAYS as PHARMACY_EXPIRY_WINDOW_DAYS } from './pharmacy.rules.js';
