import { productVisible } from '@/app/access';

/**
 * The role dashboards of "My analytics", in display order: who may open each one (the API checks
 * the same permission) and which product it belongs to. A view of a product the organization does
 * not use is never offered.
 */
export const VIEWS = [
  {
    id: 'clinic',
    label: 'Clinic',
    product: 'SUNTEK_OPS',
    show: (a) => a.can('intelligence.read'),
  },
  {
    id: 'doctor',
    label: 'My patients',
    product: 'SUNTEK_OPS',
    show: (a) => a.can('clinical.write'),
  },
  {
    id: 'reception',
    label: 'Front desk',
    product: 'SUNTEK_OPS',
    show: (a) => a.can('appointments.manage') && a.can('queue.manage'),
  },
  { id: 'nursing', label: 'Ward', product: 'SUNTEK_OPS', show: (a) => a.can('nursing.record') },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    product: 'SUNTEK_OPS',
    show: (a) => a.can('pharmacy.dispense'),
  },
  { id: 'lab', label: 'Lab', product: 'SUNTEK_OPS', show: (a) => a.can('lab.process') },
  {
    id: 'hr',
    label: 'People',
    product: 'SUNTEK_MGT',
    show: (a) => a.can('employees.read') && a.can('attendance.read'),
  },
  { id: 'me', label: 'Me', product: 'SUNTEK_MGT', show: (a) => Boolean(a.me.employee) },
];

/** The views this person may open; `products` limits them to one product's app. */
export const viewsFor = (auth, products = null) =>
  VIEWS.filter(
    (v) =>
      (!products || products.includes(v.product)) &&
      productVisible(auth, v.product) &&
      v.show(auth),
  );
