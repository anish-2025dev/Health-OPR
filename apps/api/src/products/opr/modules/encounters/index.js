/** Encounters (patient visits). Other modules import only from here. */
export { encountersRouter } from './encounters.routes.js';
export {
  admitIntoEncounter,
  assertDoctorAtBranch,
  dischargeEncounter,
  openInpatientEncounter,
  openOutpatientEncounter,
} from './encounters.service.js';
