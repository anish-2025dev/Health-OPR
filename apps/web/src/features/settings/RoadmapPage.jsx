import { Badge, Card, PageHeader } from '@/components/ui';
import { PatientJourneyFlow } from '@/components/PatientJourneyFlow';

const SECTIONS = [
  {
    title: 'Core workflows',
    badge: 'Live in platform',
    tone: 'green',
    items: [
      'Patient registration, UHID (P-000001), directory search, family links & DPDP consent',
      'Appointments, walk-ins, live queue & waiting-room display',
      'Clinical consultation SOAP notes, immutable signing, addenda & e-Prescription PDF',
      'Lab & radiology orders, sample workflow, released results & abnormal flags',
      'IPD admissions, ward/bed board, transfers, maintenance & discharge',
      'Nursing station vitals, alert ranges, corrections & Medication Administration Record (MAR)',
      'Billing ledger, GST rules as data, partial payments & bank transfer mode (deposits & refunds: API live · staff UI pending)',
      'TPA & insurance claims (preauthorization → submitted → query → approved → paid, linked to bill settlement)',
      'Pharmacy batches, FEFO dispense & expiry/low-stock alerts (stock returns & draft charge adjustment: API live · staff UI pending)',
      'Full HRMS: staff, shifts, attendance with geofence, leave, payroll, tasks, loans & messages',
      'Hospital intelligence, role analytics dashboards & audit trail',
    ],
  },
  {
    title: 'Hospital deployment & reviews',
    badge: 'Needs sign-off',
    tone: 'amber',
    items: [
      'DPDP privacy notice legal review & clinical sign-off (D1 switches for real hospitals)',
      'MSG91 DLT templates & Meta-approved WhatsApp OTP / appointment templates',
      'Private S3 / R2 / OCI Object Storage bucket for claim evidence uploads',
      'Tax adviser review (CGST/SGST/IGST split, GSTIN/HSN/SAC invoice format)',
      'Payroll adviser review (statutory rules & TDS retention period)',
      'External penetration test & k6 load testing on staging VM (QA Q7)',
    ],
  },
  {
    title: 'Extended platform',
    badge: 'Planned',
    tone: 'brand',
    items: [
      'Online payment gateway adapter (Razorpay with signed webhooks)',
      'ABHA / ABDM interoperability & consent-based record exchange',
      'Operation theatre (OT) scheduling & emergency triage queues',
      'Pharmacy POs/suppliers, inter-branch transfers & HSN codes',
      'Lab DICOM/PDF report attachments, barcodes & age/sex reference ranges',
      'Early-warning scores (NEWS/EWS), care plans & AI-assisted reporting',
      'Native mobile apps / PWA & WebSocket live updates',
    ],
  },
];

/** In-app Features & Roadmap view matching healthos-integrated (1).html and docs/roadmap.md. */
export function RoadmapPage() {
  return (
    <>
      <PageHeader
        title="Features & roadmap"
        description="Overview of implemented modules, deployment sign-off gates and planned platform extensions."
      />
      <div className="space-y-6">
        <Card title="Patient journey">
          <PatientJourneyFlow />
        </Card>
        <div className="grid gap-4 lg:grid-cols-3">
          {SECTIONS.map((s) => (
            <Card key={s.title} title={s.title}>
              <div className="mb-3">
                <Badge tone={s.tone}>{s.badge}</Badge>
              </div>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-700">
                {s.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
