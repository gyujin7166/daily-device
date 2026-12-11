import type { FullConfig } from '@playwright/test';

// The web server opens its database connections on the first requests, and the E2E
// database sometimes refuses or drops a new connection (P1001, P1017). Open them before
// the tests, so the first test does not fail on a connection that is still being made.
const WARM_UP_PATH = '/api/products/categories';
// The connection_limit of the E2E database URL, so every pooled connection is opened.
const CONCURRENT_REQUESTS = 3;
const MAX_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 60_000;
const RETRY_DELAY_MS = 3_000;

const requestSucceeds = async (url: string) => {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
};

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) {
    throw new Error('Playwright global setup requires a baseURL.');
  }
  const url = new URL(WARM_UP_PATH, baseURL).toString();

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, () => requestSucceeds(url)),
    );
    if (results.every(Boolean)) {
      return;
    }
    console.warn(
      `Database warm-up: ${results.filter((ok) => !ok).length} of ${CONCURRENT_REQUESTS} requests to ${WARM_UP_PATH} failed (attempt ${attempt}/${MAX_ATTEMPTS}).`,
    );
    if (attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }

  throw new Error(
    `The web server could not reach the database after ${MAX_ATTEMPTS} warm-up attempts.`,
  );
}
