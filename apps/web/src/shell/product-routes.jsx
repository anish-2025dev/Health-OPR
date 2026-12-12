import { Route } from 'react-router';
import { PAGES, canOpen, pathIn } from '@/app/page-permissions';

/**
 * Routes of a product's pages (plan M6d). A product lists its pages as `{ path, Page }`; the guard
 * of each page is its row in the page-permission table (`app/page-permissions.js`), so the table
 * is the only place that says who may open a page. Pages a build doesn't have are left out.
 *
 * `Guard` is the build's page guard (`shell/guards.jsx`), given `allow(auth)`.
 */
export function productRoutes(pages, { build, Guard }) {
  return pages.flatMap(({ path, Page }) => {
    const row = PAGES.find((p) => p.path === path);
    if (!row) throw new Error(`${path} has no row in the page-permission table`);
    if (!row.builds.includes(build)) return [];
    return [
      <Route
        key={path}
        path={pathIn(row, build).slice(1)}
        element={
          <Guard allow={(auth) => canOpen(row, auth, build)}>
            <Page />
          </Guard>
        }
      />,
    ];
  });
}
