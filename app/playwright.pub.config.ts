// The friends' trail viewer's e2e (docs/sharing.md "The viewer"): its own build (`npm run build:pub`, vite.pub.config.ts)
// served by `vite preview` at /, the relay mocked in the spec,
// in Playwright's WebKit as an iPhone 15 (the friends' phones are anyone's; ours are iPhones). Apart from the app's
// suite (playwright.config.ts): another build, another server. Nothing leaves the preview: the map's tiles are
// answered locally (e2e/mapTiles.ts), any other host fails the test (e2e-pub/viewer.spec.ts).
//   npm run e2e:pub
import { defineConfig, devices } from '@playwright/test';
import { awakeWhileTesting } from './scripts/e2e-awake.ts';
import { checkoutPort } from './scripts/port.ts';

awakeWhileTesting();

// (a checkout's own port, beside the app suite's)
const PORT = Number(process.env.E2E_PUB_PORT ?? checkoutPort(import.meta.dirname, 5200, 700, 11));

export default defineConfig({
  testDir: 'e2e-pub',
  timeout: 30_000,
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  retries: process.env.CI ? 1 : 0,
  fullyParallel: true,
  reporter: 'list',
  projects: [{ name: 'webkit', use: { ...devices['iPhone 15'] } }],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    serviceWorkers: 'block',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo'
  },
  webServer: {
    command: `npm run build:pub && npx vite preview -c vite.pub.config.ts --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  }
});
