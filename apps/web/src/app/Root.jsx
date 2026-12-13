import { Suspense, lazy } from 'react';
import { ServiceStatus } from '@/components/ServiceStatus';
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
    case 'patient':
      return lazy(() => import('@/patient/PatientApp'));
    case 'platform':
      return lazy(() => import('@/platform/PlatformApp'));
    case undefined:
    case 'staff':
      return lazy(() => import('./StaffRoot'));
    default: {
      // A product's own build (its catalog `mode`): the staff app with that product only (M6e).
      const StaffRoot = lazy(() => import('./StaffRoot'));
      return () => <StaffRoot build={surface} />;
    }
  }
}

const Surface = getSurface();

export function Root() {
  return (
    <>
      <EnvironmentBanner />
      <ServiceStatus />
      <Suspense fallback={<LoadingScreen />}>
        <Surface />
      </Suspense>
    </>
  );
}
