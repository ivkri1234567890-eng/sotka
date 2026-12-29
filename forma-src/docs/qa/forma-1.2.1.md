# Forma 1.2.1 candidate — QA only, not a release

The project save race was reproduced in a clean browser context: change width from 480 to 520 mm, immediately retain the project in "Мои проекты", then reload. The delayed draft write could overwrite the explicit save. Also, a delayed write could recreate a discarded draft.

The candidate serializes the persistence queue, commits on transaction completion rather than individual request success, reports write failures without shadow writes, and presents saving/saved/error status. Calculation, geometry, layout, export schema and native APK are unchanged.

Validation:
- TypeScript noEmit: pass.
- Locked dependencies (npm ci): 56/56 unit tests pass; web build passes.
- Three separate synthetic storage integrations pass using fake-indexeddb 6.2.4 (fresh read after save, discard, transaction abort then retry). Optional fixture is stored as text to avoid introducing an unpinned test dependency into production.
- Actual patched desktop/mobile UI validation remains outstanding; no claim of a browser pass. The local browser environment did not have sufficient free memory and the cloud browser could not access the local test server.
- This branch must not be deployed to GitHub Pages or merged until the real user-entry UI passes.

Reproduce: npm ci; npx tsc --noEmit; npx vitest run --maxWorkers=1 --minWorkers=1; npx vite build --mode web.
Browser test: start npx vite --host 127.0.0.1 --port 4179; set FORMA_TEST_URL if necessary, use Playwright installed in a dedicated testing environment, run node tests/e2e-save-order.cjs. It tests desktop/iPhone 13: save immediately, reload, JSON, invalid dimension, discard.
Optional synthetic storage test: in a separate disposable copy install fake-indexeddb@6.2.4 with npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund; copy docs/qa/store-integration.test.ts.txt into tests/store-integration.test.ts; run npx vitest run tests/store-integration.test.ts --maxWorkers=1 --minWorkers=1. Restore clean npm ci before final build.
