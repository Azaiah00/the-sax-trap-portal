import { defineConfig } from '@playwright/test';

const PORT = 8799;
export const E2E = { FRED_PIN: '135790', AZAIAH_PIN: '246801', AUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else-0000' };

/**
 * End-to-end tests run against the local server: PGlite database and local file storage in .data/e2e,
 * wiped at every start. Installed Chrome is used so MP4 (H.264), AAC and MP3 play as they do for us.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PW_CHANNEL || 'chrome',
    acceptDownloads: true,
    actionTimeout: 15_000,
    permissions: ['clipboard-read', 'clipboard-write'],
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
    trace: 'off', video: 'off',
  },
  webServer: {
    command: `node -e "require('fs').rmSync('.data/e2e',{recursive:true,force:true})" && npx tsx server/local.ts`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { PORT: String(PORT), DATA_DIR: '.data/e2e', NO_ENV_FILE: '1', STORAGE_WARN_GB: '40', ...E2E },
  },
});
