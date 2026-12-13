/**
 * Encounter rules (pure, unit-tested). An encounter is one visit of a patient to a branch.
 * `admitted` and `discharged` are set only by the IPD module (admission and discharge); staff can
 * close an open OPD/emergency visit by hand.
 */
export const VISIT_TYPES = Object.freeze(['opd', 'ipd', 'emergency']);
export const ENCOUNTER_STATUSES = Object.freeze(['open', 'admitted', 'discharged', 'closed']);

const MANUAL_TRANSITIONS = Object.freeze({
  open: ['closed'],
  admitted: [],
  discharged: [],
  closed: [],
});

/** True when staff may move an encounter from `from` to `to` through PATCH /encounters/:id. */
export const canChangeStatusByHand = (from, to) =>
  from === to || (MANUAL_TRANSITIONS[from] ?? []).includes(to);

/** An admission may attach to an existing encounter only while that visit is still open. */
export const canAdmitInto = (status) => status === 'open';

/** Whether the encounter's details (doctor, department) may still be edited. */
export const isEditable = (status) => status === 'open' || status === 'admitted';
