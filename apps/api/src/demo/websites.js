/**
 * DEMO2 ONLY (branch demo2, never main): serves the built staff app at / and the patient website at
 * /patient/ from the API itself, so the free demo is ONE Render service with ONE address. Nothing
 * forwards /api to another service, so the demo never breaks when Render assigns a new address.
 *
 * Built by the demo's build command: apps/web/dist (staff) and apps/web/dist-patient (patient,
 * built with VITE_BASE_PATH=/patient/). Missing builds are skipped with a warning.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web');

/** Everything except the API and the health check falls back to the staff app's index.html. */
const STAFF_PAGES = /^\/(?!api(\/|$)|healthz$|patient(\/|$)).*/;
const PATIENT_PAGES = /^\/patient(\/.*)?$/;

export function serveDemoWebsites(app, logger) {
  for (const [mount, dir, pages] of [
    ['/patient', 'dist-patient', PATIENT_PAGES],
    ['/', 'dist', STAFF_PAGES],
  ]) {
    const root = path.join(webRoot, dir);
    const index = path.join(root, 'index.html');
    if (!fs.existsSync(index)) {
      logger?.warn({ dir }, 'demo websites: build not found, not served');
      continue;
    }
    app.use(
      mount,
      express.static(root, {
        index: false,
        setHeaders(res, file) {
          // Hashed bundles never change; everything else is re-checked.
          if (file.includes(`${path.sep}assets${path.sep}`))
            res.set('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.get(pages, (req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }
}
