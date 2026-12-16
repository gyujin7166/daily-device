import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';

import { configureE2EWebServerDatabaseUrl } from './scripts/e2eDatabaseUrl';

loadEnv({ path: '.env.local', quiet: true });
loadEnv({ quiet: true });

const baseURL = 'http://localhost:3100';
const isCI = Boolean(process.env.CI);
const playwrightDatabaseUrl = process.env.PLAYWRIGHT_DATABASE_URL;
const databaseConnectionMode =
  process.env.DATABASE_CONNECTION_MODE ?? 'serverless';
const databaseUrl =
  playwrightDatabaseUrl && databaseConnectionMode === 'direct'
    ? configureE2EWebServerDatabaseUrl(playwrightDatabaseUrl)
    : (playwrightDatabaseUrl ?? process.env.DATABASE_URL);
const webServerCommand = isCI
  ? 'npm run start -- --hostname localhost --port 3100'
  : 'npm run dev -- --hostname localhost --port 3100';
const testUserEmail = 'playwright@daily-device.local';
const testUserName = 'Playwright User';

if (process.env.CI && !playwrightDatabaseUrl) {
  throw new Error('CI E2E requires PLAYWRIGHT_DATABASE_URL.');
}

if (!databaseUrl) {
  throw new Error('Playwright requires a database URL.');
}

process.env.DATABASE_URL = databaseUrl;
process.env.DEMO_USER_EMAIL = testUserEmail;
process.env.DEMO_USER_NAME = testUserName;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/globalSetup.ts',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    locale: 'ko-KR',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: webServerCommand,
    env: {
      ...(isCI ? {} : { NEXT_DIST_DIR: '.next-playwright' }),
      AUTH_URL: baseURL,
      NEXTAUTH_URL: baseURL,
      DATABASE_URL: databaseUrl,
      DATABASE_CONNECTION_MODE: databaseConnectionMode,
      DEMO_USER_EMAIL: testUserEmail,
      DEMO_USER_NAME: testUserName,
    },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
