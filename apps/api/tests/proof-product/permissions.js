/** The proof product's one permission and one role (data only, like a real product's file). */
export const permissions = Object.freeze({
  PROOF_NOTES_READ: 'proof_notes.read',
});

export const roles = Object.freeze({
  proof_viewer: { label: 'Proof viewer', permissions: [permissions.PROOF_NOTES_READ] },
});
