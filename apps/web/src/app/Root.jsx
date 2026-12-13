import { Suspense, lazy } from 'react';
import { LoadingScreen } from '@/components/LoadingScreen';
import { EnvironmentBanner } from '@/components/EnvironmentBanner';

/**
 * Multi-product surface selection:
 * - 'mgt': Suntek-HRS (Human Resource Management System)
 * - 'ops': Suntek-OPR (Hospital Management and Operations)
 * - 'patient': Standalone Public Patient Portal
 * - 'platform': Operator Control Plane Console
 * - 'staff' (default): Full legacy combined portal for backward compatibility
 */
function getSurface() {
  const surface = import.meta.env.VITE_APP_SURFACE;
  switch (surface) {
    case 'mgt':
    case 'ops': {
      // A product's own build: the staff app with that product only (plan M6e).
      const StaffRoot = lazy(() => import('./StaffRoot'));
      return () => <StaffRoot build={surface} />;
    }
    case 'patient':
      return lazy(() => import('@/patient/PatientApp'));
    case 'platform':
      return lazy(() => import('@/platform/PlatformApp'));
    case 'staff':
    default:
      return lazy(() => import('./StaffRoot'));
  }
}

const Surface = getSurface();

export function Root() {
  return (
    <>
      <EnvironmentBanner />
      <Suspense fallback={<LoadingScreen />}>
        <Surface />
      </Suspense>
    </>
  );
}
