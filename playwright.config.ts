// The web dashboard's e2e tests (npm run e2e:web): a real server on a scratch knowledge base
// and a scratch port per file (tests/web/fixture.ts).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/web',
  testMatch: '**/*.pw.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results/web',
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
});
