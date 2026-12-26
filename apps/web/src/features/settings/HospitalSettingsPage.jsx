import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { DEMO_MODE } from '@/lib/demo';
import {
  Alert,
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Spinner,
} from '@/components/ui';

const READINESS_ITEMS = [
  'PostgreSQL 17 with Row-Level Security (RLS) on tenant tables',
  'RBAC with 14 roles and clinician-only authorship guards (D1 switches)',
  'Multi-branch scoping with attendance geofence support',
  'Immutable audit logs, payment ledger, MAR and signed clinical notes',
  'Automated nightly backups & restore-drill kit (deploy/oracle/)',
  'Pending go-live reviews: DPDP legal notice, GST/tax split, TDS statutory rules, external pentest',
];

/** Hospital Profile & Operational Readiness page (HTML parity for Settings). */
export function HospitalSettingsPage() {
  const qc = useQueryClient();
  const org = useQuery({
    queryKey: ['organization', 'current'],
    queryFn: () => apiFetch('/organizations/current'),
  });
  const [name, setName] = useState(null);
  const [legalName, setLegalName] = useState(null);
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      apiFetch('/organizations/current', {
        method: 'PATCH',
        body: {
          name: (name ?? org.data?.name ?? '').trim(),
          legalName: (legalName ?? org.data?.legalName ?? '').trim() || null,
        },
      }),
    onSuccess: () => {
      setSaved(true);
      setName(null);
      setLegalName(null);
      qc.invalidateQueries({ queryKey: ['organization', 'current'] });
    },
  });

  if (org.isPending) return <Spinner />;
  if (org.error) return <ErrorMessage error={org.error} />;
  const data = org.data;

  return (
    <>
      <PageHeader
        title="Hospital settings"
        description="Organization profile, currency, version and production readiness checklist."
      />
      <div className="space-y-6">
        <Card title="Hospital profile">
          {saved && (
            <div className="mb-3">
              <Alert tone="green">Hospital profile saved.</Alert>
            </div>
          )}
          <ErrorMessage error={save.error} />
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              setSaved(false);
              save.mutate();
            }}
          >
            <Field label="Hospital name" htmlFor="hs-name">
              <Input
                id="hs-name"
                required
                minLength={2}
                value={name ?? data.name ?? ''}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Legal name" htmlFor="hs-legal">
              <Input
                id="hs-legal"
                value={legalName ?? data.legalName ?? ''}
                onChange={(e) => setLegalName(e.target.value)}
              />
            </Field>
            <Field label="Organization code" htmlFor="hs-slug">
              <Input id="hs-slug" value={data.slug ?? ''} disabled />
            </Field>
            <Field label="Currency" htmlFor="hs-currency">
              <Input id="hs-currency" value="INR (₹)" disabled />
            </Field>
            <Field label="Time zone" htmlFor="hs-tz">
              <Input id="hs-tz" value={data.timezone ?? 'Asia/Kolkata'} disabled />
            </Field>
            <Field label="Application version" htmlFor="hs-ver">
              <Input id="hs-ver" value="HealthOS Platform 0.1.0" disabled />
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={save.isPending}>
                Save profile
              </Button>
            </div>
          </form>
        </Card>
        {DEMO_MODE && (
          <Card title="Demo data management">
            <Alert tone="amber">
              This shared demo resets automatically every night at 03:00 IST with fresh fictional
              data. Manual destructive reset is intentionally disabled on the shared demo for
              safety.
            </Alert>
          </Card>
        )}
        <Card title="Production readiness checklist">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-700">
            {READINESS_ITEMS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
