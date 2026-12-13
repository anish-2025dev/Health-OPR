import { createContext, useContext } from 'react';

/**
 * Which web build is rendering (plan M6e): `app` (the combined app) or a product's own build
 * (`src/products/registry.js`, `WEB_BUILDS`). Set once by the staff app; read by pages and menus
 * that show only the build's products.
 */
export const BuildContext = createContext('app');

export const useBuild = () => useContext(BuildContext);
