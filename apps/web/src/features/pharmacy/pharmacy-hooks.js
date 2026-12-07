import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';
import { paiseToRupees, rupeesToPaise } from '@/lib/money';

/** What the signed-in person may do here. The API enforces every rule; this only hides actions. */
export function usePharmacyAccess() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  return {
    auth,
    canManage: auth.can('pharmacy.manage') && writable,
    canDispense: auth.can('pharmacy.dispense') && writable,
  };
}

/** "45.5" typed by a person -> "45.50", or null when it is not an amount. */
export function normalizePrice(value) {
  const paise = rupeesToPaise(value);
  return paise === null ? null : paiseToRupees(paise);
}

export const useRefreshPharmacy = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['pharmacy'] });
    qc.invalidateQueries({ queryKey: ['billing'] });
  };
};
