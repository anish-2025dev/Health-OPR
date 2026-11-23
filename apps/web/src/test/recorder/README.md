# Screen fixtures recorder (QA Q2)

The screen tests (`*Screens.test.jsx`, `PatientSite.test.jsx`, `PlatformConsole.test.jsx`,
`RecordedScreens.test.jsx`) replay API responses recorded from the real API, so they check the
screens against real response shapes instead of hand-written mocks. The fixtures in
`src/test/fixtures/*.json` hold **fictional E2E data only** (`e2e/seed.js` plus the E2E journeys);
never record from a database with real people in it.

## When to record again

After an API response shape changes or a screen starts calling a new endpoint. `RecordedScreens`
then shows which screens fail with the new responses.

## How

1. Run the browser journeys so the throwaway `healthos_e2e_test` database is full:

   ```bash
   npm run e2e
   ```

2. Start the API against that database (Playwright stops it after the run). From the repository
   root, with the variables from `e2e/env.js` (`apiEnv`), run `node apps/api/src/server.js`.
3. Record (it signs in once per role; employee and patient sign-in codes are limited per 15
   minutes, so wait or reset `otp_challenges` in the E2E database between runs):

   ```bash
   npm run test:record-fixtures --workspace apps/web
   ```

   `RECORD_ONLY=privacy,doctors` re-records only those screens.

4. Run `npm test --workspace apps/web` and review the fixture diff before committing.

The recorder only sends GET requests to the API; writes are answered locally, so recording never
changes data. Tests freeze `Date` at `recordedAt`, so "today" and "tomorrow" in the recording stay
valid whenever the tests run.
