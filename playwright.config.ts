import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  use: { channel: process.env.E2E_CHANNEL, baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${port}`, trace: "retain-on-failure" },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `pnpm exec next dev -p ${port}`, url: `http://localhost:${port}/api/health`, reuseExistingServer: true, timeout: 120_000 },
});
