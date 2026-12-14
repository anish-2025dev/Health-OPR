import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { InvitePage } from '@/features/auth/InvitePage';
import { PlatformApp } from '@/platform/PlatformApp';
import { AppLayout } from './AppLayout';
import { pathVisible } from './access';
import { accountLinksFor, homePath, navFor } from './navigation';
import { RequirePermission as Guard, RequireAuth, RequireAuthBare } from '@/shell/guards';
import { productRoutes } from '@/shell/product-routes';
import { ProductLayout } from '@/shell/ProductLayout';
import { BuildContext, useBuild } from '@/shell/build';
import { productsOfBuild, useProductBadges } from '@/products/registry';
import { PRODUCT_ROUTES, SHARED_PAGES } from '@/products/routes';

/**
 * Page guard of every build. Pages of a product the organization doesn't use go home with no hint
 * that they exist; a product's own build may word the no-access page its own way.
 */
function RequirePermission(props) {
  const build = useBuild();
  const message = build === 'app' ? undefined : productsOfBuild(build)[0]?.shell.noAccess;
  return <Guard visible={pathVisible} message={message} {...props} />;
}

function HomeRoute() {
  const auth = useAuth();
  const to = homePath(auth, useBuild());
  if (to) return <Navigate to={to} replace />;
  return <DashboardPage />;
}

/** The layout of a product's own build: its name and a flat menu of its pages (plan M6e). */
function ProductBuildLayout() {
  const auth = useAuth();
  const build = useBuild();
  const [product] = productsOfBuild(build);
  const badges = useProductBadges(auth, [product]);
  const nav = navFor(auth, build).flatMap((g) => g.items);
  const profileTo = accountLinksFor(auth, build)[0]?.to;
  return (
    <ProductLayout
      name={product.label}
      {...product.shell}
      nav={nav}
      profileTo={profileTo}
      badges={badges}
    />
  );
}

/**
 * The staff app (plan M6e). `build` is `app` (the combined app that is deployed) or a product's
 * own build, which has only that product's pages and the shared ones. Pages and guards come from
 * the products' page lists and the page-permission table, the same for every build.
 */
export function App({ build = 'app' }) {
  const products = productsOfBuild(build);
  const routes = products.map((p) => PRODUCT_ROUTES[p.key]);
  const options = { build, Guard: RequirePermission };
  return (
    <BuildContext.Provider value={build}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/invite" element={<InvitePage />} />
        {build === 'app' && <Route path="/platform/*" element={<PlatformApp />} />}
        {routes
          .flatMap((r) => r.publicPages)
          .map(({ path, Page, bare }) => (
            <Route
              key={path}
              path={path}
              element={
                bare ? (
                  <RequireAuthBare>
                    <Page />
                  </RequireAuthBare>
                ) : (
                  <Page />
                )
              }
            />
          ))}
        <Route element={<RequireAuth layout={build === 'app' ? AppLayout : ProductBuildLayout} />}>
          <Route index element={<HomeRoute />} />
          {productRoutes(SHARED_PAGES, options)}
          {routes.map((r) => productRoutes(r.pages, options))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BuildContext.Provider>
  );
}
