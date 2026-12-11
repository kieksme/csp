import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './browser', testMatch: 'admin-chats.spec.ts', timeout: 60000,
  workers: 1, use: { baseURL: 'http://127.0.0.1:5230', trace: 'retain-on-failure' },
  projects: [ { name: 'desktop', use: { ...devices['Desktop Chrome'] } }, { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } } ],
  webServer: { command: 'OTEL_SDK_DISABLED=true pnpm exec tsx tests/helpers/admin-chats-server.ts', url: 'http://127.0.0.1:5230/health', reuseExistingServer: false, timeout: 120000 },
});
