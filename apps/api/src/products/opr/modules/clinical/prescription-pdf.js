import PDFDocument from 'pdfkit';

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(d);
};

/**
 * Renders a printable e-Prescription PDF from a signed prescription snapshot.
 * Deliberately excludes private clinical note text so pharmacists holding only
 * `prescriptions.read` can safely print the prescription.
 * Returns a Promise<Buffer>.
 */
export function renderPrescriptionPdf({ organization, branch, doctor, patient, prescription }) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 44,
    info: {
      Title: `Prescription - ${patient.fullName}`,
      Author: doctor?.displayName ?? organization.name,
    },
  });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const width = doc.page.width - 88;
  doc.font('Helvetica-Bold').fontSize(17).fillColor('#101d35').text(organization.name, 44, 44);
  if (branch?.name) {
    doc.font('Helvetica').fontSize(10).fillColor('#475569').text(branch.name);
  }
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#2563eb')
    .text('e-Prescription', 44, 44, { align: 'right', width });
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#64748b')
    .text(`Date: ${formatDate(prescription.signedAt)}`, 44, 60, { align: 'right', width });

  doc.moveDown(1.8);
  const topY = doc.y;
  doc
    .moveTo(44, topY)
    .lineTo(44 + width, topY)
    .strokeColor('#cbd5e1')
    .lineWidth(1)
    .stroke();
  doc.moveDown(0.8);

  // Patient & doctor summary
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Patient: ', { continued: true });
  doc.font('Helvetica').text(`${patient.fullName} (${patient.patientNumber})`);
  doc.font('Helvetica-Bold').text('Doctor: ', { continued: true });
  doc.font('Helvetica').text(doctor?.displayName ?? '—');
  doc.moveDown(1);

  // Medicines table
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a').text('Rx — Prescribed Medicines');
  doc.moveDown(0.5);

  const items = prescription.items ?? [];
  if (!items.length) {
    doc.font('Helvetica-Oblique').fontSize(10).fillColor('#64748b').text('No medicines listed.');
  } else {
    items.forEach((item, idx) => {
      const lineTitle = `${idx + 1}. ${item.medicineName}${item.quantity ? ` (Qty: ${item.quantity})` : ''}`;
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#17243a').text(lineTitle);
      const parts = [item.dose, item.frequency, item.duration, item.route].filter(Boolean);
      if (parts.length) {
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#334155')
          .text(`   ${parts.join(' · ')}`);
      }
      if (item.instructions) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(9)
          .fillColor('#475569')
          .text(`   Instructions: ${item.instructions}`);
      }
      doc.moveDown(0.5);
    });
  }

  if (prescription.notes) {
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text('Advice for the patient');
    doc.font('Helvetica').fontSize(9.5).fillColor('#334155').text(prescription.notes);
  }

  doc.moveDown(2);
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#64748b')
    .text(
      `Digitally signed record · Generated from HealthOS (Suntek-OPR). Verify before dispensing.`,
      44,
      doc.page.height - 64,
      { align: 'center', width },
    );

  doc.end();
  return done;
}
