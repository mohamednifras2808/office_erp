import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  reporter: "list",
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    headless: true,
  },
  webServer: {
    command: "npm.cmd run start -- -p 3100",
    url: "http://127.0.0.1:3100/api/health",
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PGLITE_DATA_DIR: "./.tmp-e2e-db",
      NODE_ENV: "production",
      ALLOW_INSECURE_LOCAL_HTTP: "true",
      SESSION_SECRET: "e2e-test-session-secret-at-least-32-chars",
      BACKUP_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    },
  },
});
