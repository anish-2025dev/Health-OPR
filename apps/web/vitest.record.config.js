import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vite.config.js';

// Records API fixtures for the screen tests (QA Q2). Not part of `npm test`: it needs the API on
// :4000 with the fictional E2E data (`npm run e2e` first). See src/test/recorder/README.md.
export default defineConfig((env) =>
  mergeConfig(base(env), {
    test: {
      include: ['src/test/recorder/**/*.record.jsx'],
      testTimeout: 600_000,
    },
  }),
);
