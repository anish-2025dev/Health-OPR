import { SHARED_PERMISSIONS } from '../../shared/staff-access/shared-permissions.js';

/**
 * Suntek-OPR permissions and roles (plan M2b, P5). Names are globally unique across products; the
 * combined catalog (`src/products/roles.js`) refuses a duplicate. OPR roles hold shared and OPR
 * permissions only, never salary or HR permissions (spec).
 */
export const permissions = Object.freeze({
  // Phases 3–4: patients (administrative data only; no clinical records) and privacy.
  PATIENTS_READ: 'patients.read',
  PATIENTS_MANAGE: 'patients.manage', // register, edit, link contacts, record consent
  PRIVACY_MANAGE: 'privacy.manage', // privacy notices, duplicate review, data principal requests
  // Phases 5 + 7: doctors, appointments and the queue.
  DOCTORS_MANAGE: 'doctors.manage', // doctor profiles, weekly schedules, time off
  APPOINTMENTS_READ: 'appointments.read',
  APPOINTMENTS_MANAGE: 'appointments.manage', // book, cancel, walk-ins, any queue in branch scope
  QUEUE_MANAGE: 'queue.manage', // check in, call, start, complete (doctors: their own queue only)
  // HMS P2: wards, beds, admissions, transfers and discharge (roadmap §7).
  IPD_READ: 'ipd.read',
  IPD_MANAGE: 'ipd.manage', // admit, transfer, discharge, bed status, add wards and beds
  // Admission notes and discharge summaries are clinical text: clinical staff only, never the
  // front desk (roadmap §7 invariant "Reception never sees clinical notes").
  IPD_NOTES: 'ipd.notes',
  // HMS P3: patient bills and payments. Taking money is separate from preparing the bill.
  BILLING_READ: 'billing.read', // bills, lines, payments and the tax rules in force
  BILLING_MANAGE: 'billing.manage', // open a bill, add/remove lines on a draft, finalize, cancel
  BILLING_PAY: 'billing.pay', // record a payment
  BILLING_REFUND: 'billing.refund', // record a refund / credit note against paid bills
  // TPA & patient insurance claims (distinct from HR employee claims).
  INSURANCE_READ: 'insurance.read',
  INSURANCE_MANAGE: 'insurance.manage', // manage payers, create claims, move up to approved/rejected
  INSURANCE_SETTLE: 'insurance.settle', // mark claim paid and settle linked bill
  // GST rates are data (owner decision 2026-12-06): only an owner or admin drafts, approves or
  // ends a tax rule.
  TAX_RULES_MANAGE: 'tax_rules.manage',
  // HMS P4: pharmacy stock and dispensing. Dispensing adds a pharmacy charge to the patient's open
  // bill (owner decision 2026-12-06) without needing billing permissions.
  PHARMACY_READ: 'pharmacy.read', // items, batches, stock ledger, alerts, dispenses
  PHARMACY_MANAGE: 'pharmacy.manage', // add/edit items, receive stock, adjust, mark expired
  PHARMACY_DISPENSE: 'pharmacy.dispense', // dispense to a patient (FEFO, billed)
  // HMS P5: lab and radiology. Ordering adds a diagnostic charge to the patient's open bill (owner
  // decision 2026-12-06). Result values, findings and abnormal flags are clinical (lab.results):
  // the front desk orders and follows the status only.
  LAB_READ: 'lab.read', // test catalogue, orders and their status
  LAB_RESULTS: 'lab.results', // result values, abnormal flags, radiology findings
  LAB_ORDER: 'lab.order', // order tests for a patient (billed), cancel before sample collection
  LAB_PROCESS: 'lab.process', // collect the sample, start, enter results
  LAB_RELEASE: 'lab.release', // release a result (final)
  LAB_MANAGE: 'lab.manage', // add and change tests in the catalogue
  // HMS P6: nursing station. Readings and nursing notes are clinical: never the front desk.
  // Alert ranges are the organization's own data, set by its clinical team (nursing.manage).
  NURSING_READ: 'nursing.read', // ward patients, readings, flags, notes, alert ranges
  NURSING_RECORD: 'nursing.record', // record readings and notes, correct a reading (append-only)
  NURSING_MANAGE: 'nursing.manage', // set the vital-sign alert ranges
  // HMS P7: consultation notes and prescriptions. Clinical authorship belongs to doctors: only a
  // doctor writes and signs, and only their own notes (object ownership in the service). Owners,
  // admins, clinic managers and nurses read signed notes; the front desk never does. Pharmacists
  // see signed prescriptions only, never the note text.
  CLINICAL_READ: 'clinical.read', // signed notes, addenda, prescriptions; own drafts
  CLINICAL_WRITE: 'clinical.write', // start a consultation, edit own drafts, add addenda to own notes
  CLINICAL_SIGN: 'clinical.sign', // sign own notes (then immutable)
  PRESCRIPTIONS_READ: 'prescriptions.read', // signed prescriptions (pharmacy), no note text
  // HMS P8: the hospital intelligence dashboard (aggregates only, read-only). Each section of it
  // also needs that module's read permission (ipd.read, lab.read, billing.read, ...).
  INTELLIGENCE_READ: 'intelligence.read',
});

const P = { ...SHARED_PERMISSIONS, ...permissions };

/**
 * Clinical authorship (HMS P7, decided 2026-12-06): writing and signing a consultation note is a
 * doctor's act. An owner or admin reads notes but never writes or signs them, even though they
 * otherwise hold every permission.
 */
export const clinicianOnly = Object.freeze([permissions.CLINICAL_WRITE, permissions.CLINICAL_SIGN]);

export const roles = Object.freeze({
  clinic_manager: {
    label: 'Clinic manager',
    // Clinic side only (owner decision 2026-11-24): no employee, attendance, leave, task or shift
    // data. USERS_READ only so a doctor profile can be linked to a staff login.
    permissions: [
      P.BRANCHES_READ,
      P.USERS_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PATIENTS_MANAGE,
      P.PRIVACY_MANAGE,
      P.DOCTORS_MANAGE,
      P.APPOINTMENTS_READ,
      P.APPOINTMENTS_MANAGE,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.IPD_NOTES,
      P.BILLING_READ,
      P.BILLING_MANAGE,
      P.BILLING_PAY,
      P.BILLING_REFUND,
      P.INSURANCE_READ,
      P.INSURANCE_MANAGE,
      P.INSURANCE_SETTLE,
      P.PHARMACY_READ,
      P.PHARMACY_MANAGE,
      P.PHARMACY_DISPENSE,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_ORDER,
      P.LAB_PROCESS,
      P.LAB_RELEASE,
      P.LAB_MANAGE,
      P.NURSING_READ,
      P.NURSING_RECORD,
      P.NURSING_MANAGE,
      P.CLINICAL_READ,
      P.PRESCRIPTIONS_READ,
      P.INTELLIGENCE_READ,
    ],
  },
  // Clinical/front-desk roles: no employee records (spec: no salary/PF/ESI access by default).
  // HR and payroll roles above get no patient permissions (spec).
  receptionist: {
    label: 'Receptionist',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PATIENTS_MANAGE,
      P.APPOINTMENTS_READ,
      P.APPOINTMENTS_MANAGE,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.BILLING_READ,
      P.BILLING_MANAGE,
      P.BILLING_PAY,
      P.INSURANCE_READ,
      P.INSURANCE_MANAGE,
      // Walk-in tests (owner decision 2026-12-06); status only, never result values.
      P.LAB_READ,
      P.LAB_ORDER,
    ],
  },
  doctor: {
    label: 'Doctor',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.APPOINTMENTS_READ,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.IPD_NOTES,
      P.BILLING_READ,
      P.PHARMACY_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_ORDER,
      P.NURSING_READ,
      P.CLINICAL_READ,
      P.CLINICAL_WRITE,
      P.CLINICAL_SIGN,
      P.PRESCRIPTIONS_READ,
    ],
  },
  nurse: {
    label: 'Nurse',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.APPOINTMENTS_READ,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_NOTES,
      P.PHARMACY_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.NURSING_READ,
      P.NURSING_RECORD,
      P.CLINICAL_READ,
      P.PRESCRIPTIONS_READ,
    ],
  },
  // Pharmacist (HMS P4, migration 36): stock and dispensing. PATIENTS_READ is the minimum needed to
  // find the patient being dispensed to (search and the administrative record; no clinical notes,
  // no appointments, no bills, no HR data).
  pharmacist: {
    label: 'Pharmacist',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PHARMACY_READ,
      P.PHARMACY_MANAGE,
      P.PHARMACY_DISPENSE,
      // Signed prescriptions to dispense (HMS P7); never the consultation note.
      P.PRESCRIPTIONS_READ,
    ],
  },
  // Lab technician (migration 36, permissions HMS P5): collects samples, enters and releases
  // results. Does not order tests (doctors and the front desk do) or change the catalogue.
  // PATIENTS_READ to identify the patient; no bills, appointments or HR data.
  lab_technician: {
    label: 'Lab technician',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_PROCESS,
      P.LAB_RELEASE,
    ],
  },
});
