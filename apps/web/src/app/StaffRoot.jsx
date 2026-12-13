import { AuthProvider } from '@/features/auth/auth-context';
import { App } from './App';

/** The staff app of a build (`app`, or a product's own build, plan M6e). */
export default function StaffRoot({ build = 'app' }) {
  return (
    <AuthProvider>
      <App build={build} />
    </AuthProvider>
  );
}
