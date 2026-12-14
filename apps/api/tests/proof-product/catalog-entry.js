import product from './product.js';
import * as access from './permissions.js';

/** The proof product's catalog entry, the one line a real product adds to `catalog.js`. */
export default Object.freeze({ product, access, load: () => import('./index.js') });
