import { apiUpload } from '@/lib/api-client';

/**
 * Claim evidence files in the browser (owner decisions 2026-11-22): photos are downscaled and
 * re-encoded as JPEG to about 1 MB before upload; PDFs are sent as they are, up to 5 MB.
 * The server checks the real type and size again.
 */
export const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
export const MAX_FILES = 3;
export const MAX_IMAGE_BYTES = 1024 * 1024;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1600;

export const isImage = (file) => /^image\/(jpeg|png|webp)$/.test(file.type);
export const isPdf = (file) => file.type === 'application/pdf';

/** Why a chosen file can't be used, or null. Images are checked after compression. */
export function fileProblem(file) {
  if (!isImage(file) && !isPdf(file)) return 'Only photos (JPEG, PNG, WebP) and PDF files';
  if (isPdf(file) && file.size > MAX_PDF_BYTES) return 'PDF files can be up to 5 MB';
  return null;
}

const toBlob = (canvas, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** Returns a JPEG Blob of at most ~1 MB (or the original if it is already small enough). */
export async function compressImage(file) {
  if (file.size <= MAX_IMAGE_BYTES * 0.9 && file.type === 'image/jpeg') return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const quality of [0.85, 0.75, 0.65, 0.55, 0.45]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= MAX_IMAGE_BYTES) return blob;
  }
  throw new Error('This photo is too large even after compression. Try a smaller photo.');
}

/** The bytes to upload for a chosen file and the name to show. */
export async function prepareUpload(file) {
  if (isPdf(file)) return { body: file, name: file.name };
  const body = await compressImage(file);
  return { body, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
}

/** File size for display, e.g. 812 KB or 4.2 MB. */
export const formatSize = (bytes) =>
  bytes >= 1024 * 1024
    ? `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`
    : `${Math.ceil(bytes / 1024)} KB`;

/** Uploads chosen files to a request; returns the names that failed. */
export async function uploadAll(claimId, files) {
  const failed = [];
  for (const f of files) {
    try {
      const { body, name } = await prepareUpload(f);
      await apiUpload(`/me/claims/${claimId}/attachments`, body, name);
    } catch {
      failed.push(f.name);
    }
  }
  return failed;
}
