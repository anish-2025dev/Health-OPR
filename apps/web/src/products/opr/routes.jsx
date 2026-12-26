import {
  PatientDetailPage,
  PatientsPage,
  RegisterPatientPage,
} from '@/features/patients/PatientsPages';
import { PrivacyPage } from '@/features/patients/PrivacyPage';
import { DoctorsPage } from '@/features/clinic/DoctorsPage';
import {
  ClinicDashboardPage,
  QueueDisplayPage,
  ReceptionPage,
  TrackPage,
} from '@/features/clinic/QueuePages';
import { AdmissionsPage } from '@/features/ipd/AdmissionsPage';
import { BillDetailPage, BillPrintPage, BillingPage } from '@/features/billing/BillingPage';
import { TaxRulesPage } from '@/features/billing/TaxRulesPage';
import { ClaimDetailPage, InsurancePage } from '@/features/insurance/InsurancePage';
import { HospitalSettingsPage } from '@/features/settings/HospitalSettingsPage';
import { RoadmapPage } from '@/features/settings/RoadmapPage';
import { PharmacyPage } from '@/features/pharmacy/PharmacyPage';
import { PharmacyItemPage } from '@/features/pharmacy/PharmacyItemPage';
import { LabPage } from '@/features/lab/LabPage';
import { LabOrderPage } from '@/features/lab/LabOrderPage';
import { NursingPage } from '@/features/nursing/NursingPage';
import { NursingChartPage } from '@/features/nursing/NursingChartPage';
import { ConsultationsPage } from '@/features/clinical/ConsultationsPage';
import { ConsultationNotePage } from '@/features/clinical/ConsultationNotePage';
import { PatientTimelinePage } from '@/features/clinical/PatientTimelinePage';
import { IntelligencePage } from '@/features/intelligence/IntelligencePage';
import { MessagingPage } from '@/features/integrations/MessagingPage';

/**
 * Suntek-OPR pages (plan M6d): each URL and its page component. Who may open a page is its row in
 * the page-permission table (`app/page-permissions.js`); `shell/product-routes.jsx` makes the
 * routes.
 */
export const pages = [
  { path: '/clinic', Page: ClinicDashboardPage },
  { path: '/reception', Page: ReceptionPage },
  { path: '/doctors', Page: DoctorsPage },
  { path: '/patients', Page: PatientsPage },
  { path: '/patients/new', Page: RegisterPatientPage },
  { path: '/patients/:id', Page: PatientDetailPage },
  { path: '/patients/:id/timeline', Page: PatientTimelinePage },
  { path: '/consultations', Page: ConsultationsPage },
  { path: '/consultations/notes/:id', Page: ConsultationNotePage },
  { path: '/admissions', Page: AdmissionsPage },
  { path: '/billing', Page: BillingPage },
  { path: '/billing/bills/:id', Page: BillDetailPage },
  { path: '/billing/bills/:id/print', Page: BillPrintPage },
  { path: '/billing/tax-rules', Page: TaxRulesPage },
  { path: '/insurance', Page: InsurancePage },
  { path: '/insurance/claims/:id', Page: ClaimDetailPage },
  { path: '/settings/hospital', Page: HospitalSettingsPage },
  { path: '/roadmap', Page: RoadmapPage },
  { path: '/intelligence', Page: IntelligencePage },
  { path: '/pharmacy', Page: PharmacyPage },
  { path: '/pharmacy/items/:id', Page: PharmacyItemPage },
  { path: '/lab', Page: LabPage },
  { path: '/lab/orders/:id', Page: LabOrderPage },
  { path: '/nursing', Page: NursingPage },
  { path: '/nursing/admissions/:id', Page: NursingChartPage },
  { path: '/privacy', Page: PrivacyPage },
  { path: '/messaging', Page: MessagingPage },
];

/**
 * Pages outside the menu: the patient's tracking page (anyone), and the waiting-room display, a
 * full screen that needs a signed-in user (`bare`).
 */
export const publicPages = [
  { path: '/track/:code', Page: TrackPage },
  { path: '/queue-display/:doctorId', Page: QueueDisplayPage, bare: true },
];
