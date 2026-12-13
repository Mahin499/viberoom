import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  expect: { timeout: 20000 },
  testMatch: "**/*.spec.ts",
  timeout: 150000,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3190",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 1440, height: 1000 },
    trace: "off",
  },
  webServer: [
    {
      command: "npx tsx tests/browser/supabase-fixture.ts",
      url: "http://127.0.0.1:3191",
      timeout: 60000,
    },
    {
      command: "npx next dev --hostname 127.0.0.1 --port 3190",
      url: "http://127.0.0.1:3190",
      timeout: 120000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3191",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-browser",
        SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
        GROQ_API_KEY: "",
        YOUTUBE_API_KEY: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
