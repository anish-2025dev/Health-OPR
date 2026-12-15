import { describe, expect, it } from 'vitest';
import { approvalSources, homePath, navFor } from './navigation';

/** A minimal auth object like useAuth() returns. */
function auth({ permissions = [], roles = ['employee'], employee = null, products } = {}) {
  const set = new Set(permissions);
  return {
    can: (p) => set.has(p),
    me: {
      roles: roles.map((role) => ({ role })),
      employee,
      entitlementMode: 'enforce',
      products: products ?? [
        { product: 'SUNTEK_OPS', visible: true, writable: true },
        { product: 'SUNTEK_MGT', visible: true, writable: true },
      ],
    },
  };
}
const links = (a) => navFor(a).flatMap((g) => g.items.map((i) => i.label));

describe('menu', () => {
  it('an HR-only organization never sees anything of the hospital product', () => {
    const owner = auth({
      permissions: [
        'owner.dashboard',
        'patients.read',
        'appointments.manage',
        'queue.manage',
        'employees.read',
      ],
      roles: ['organization_owner'],
      products: [
        { product: 'SUNTEK_OPS', visible: false, writable: false },
        { product: 'SUNTEK_MGT', visible: true, writable: true },
      ],
    });
    const l = links(owner);
    expect(l).toContain('Employees');
    for (const hidden of ['Patients', 'Reception & queue', 'Clinic today', 'Doctors'])
      expect(l).not.toContain(hidden);
  });

  it('shows each page once, and no settings to clinic staff', () => {
    const doctor = auth({
      permissions: [
        'patients.read',
        'appointments.read',
        'queue.manage',
        'branches.read',
        'holidays.read',
      ],
      roles: ['doctor'],
      employee: { id: 'e1' },
    });
    const l = links(doctor);
    expect(l).toContain('My queue');
    expect(l).not.toContain('Reception & queue');
    expect(new Set(l).size).toBe(l.length);
    for (const hidden of ['Branches', 'Holidays', 'Analytics', 'Doctors', 'Clinic today'])
      expect(l).not.toContain(hidden);
  });

  it('names the payouts page after what is paid (review M4)', () => {
    expect(links(auth({ permissions: ['claims.disburse'] }))).toContain('Loan payouts');
  });

  it('the clinic manager sees the clinic, not HR pages', () => {
    const clinic = auth({
      permissions: [
        'patients.read',
        'patients.manage',
        'privacy.manage',
        'doctors.manage',
        'appointments.read',
        'appointments.manage',
        'queue.manage',
        'users.read',
      ],
      roles: ['clinic_manager'],
    });
    const l = links(clinic);
    expect(l).toEqual(
      expect.arrayContaining(['Clinic today', 'Patients', 'Doctors', 'Patient privacy']),
    );
    for (const hidden of ['Employees', 'Attendance', 'Leave', 'Users & roles'])
      expect(l).not.toContain(hidden);
  });
});

describe('the clinic QR page (owner request 2026-12-12)', () => {
  // Receptionists print the clinic QR code, so patients register without typing the hospital code.
  // The page opens with `patients.manage` and shows them only "Family links" and "Clinic QR page";
  // the old OPR-only menu linked it with that permission, and the shared menu must too (M6e lost it).
  const receptionist = (build) =>
    navFor(
      auth({
        permissions: ['patients.read', 'patients.manage', 'appointments.manage', 'queue.manage'],
        roles: ['receptionist'],
      }),
      build,
    ).flatMap((g) => g.items.map((i) => i.label));

  it.each(['app', 'ops'])('a receptionist finds it in the %s menu', (build) => {
    expect(receptionist(build)).toContain('Patient privacy');
  });

  it('a doctor without patients.manage does not', () => {
    const doctor = auth({ permissions: ['patients.read', 'queue.manage'], roles: ['doctor'] });
    expect(links(doctor)).not.toContain('Patient privacy');
  });
});

describe('first page after sign-in', () => {
  it('owner → owner dashboard; payroll → payroll; employee → attendance', () => {
    expect(
      homePath(auth({ permissions: ['owner.dashboard'], roles: ['organization_owner'] })),
    ).toBe('/owner');
    expect(
      homePath(auth({ permissions: ['payroll.read', 'leave.read'], roles: ['payroll_manager'] })),
    ).toBe('/payroll');
    expect(homePath(auth({ employee: { id: 'e1' } }))).toBe('/my-attendance');
  });

  it('a nurse lands on the nursing station; a doctor keeps their queue (owner approved 2026-12-15)', () => {
    const clinic = [
      'patients.read',
      'appointments.read',
      'queue.manage',
      'ipd.read',
      'nursing.read',
    ];
    expect(homePath(auth({ permissions: [...clinic, 'nursing.record'], roles: ['nurse'] }))).toBe(
      '/nursing',
    );
    expect(homePath(auth({ permissions: clinic, roles: ['doctor'] }))).toBe('/reception');
  });

  it('reading leave is not deciding it: no approvals inbox for a payroll manager', () => {
    expect(
      approvalSources(auth({ permissions: ['leave.read'], roles: ['payroll_manager'] })),
    ).toEqual([]);
    const manager = auth({
      employee: { id: 'e1', isManager: true },
      roles: ['department_manager'],
    });
    expect(approvalSources(manager).map((s) => s.key)).toEqual(
      expect.arrayContaining(['leave', 'corrections', 'shifts', 'reviews']),
    );
  });

  it('profile change approvals open the Profile changes tab', () => {
    const hr = auth({ permissions: ['profile_requests.manage'], roles: ['hr_manager'] });
    expect(approvalSources(hr).find((s) => s.key === 'profiles').to).toBe('/requests?tab=profile');
  });
});
