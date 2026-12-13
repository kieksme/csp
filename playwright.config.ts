import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: 'mobile',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' },
    },
  ],
  webServer: [
    {
      command:
        'pnpm --filter csp-demo exec vite preview --outDir dist-datadog --host 127.0.0.1 --port 4178 --strictPort',
      url: 'http://127.0.0.1:4178',
      reuseExistingServer: false,
    },
    {
      command:
        'pnpm --filter csp-demo exec vite preview --outDir dist-support --host 127.0.0.1 --port 4176 --strictPort',
      url: 'http://127.0.0.1:4176',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_CHAT_RATE_LIMIT=100 CSP_DEMO=true CSP_TEAMS_DEMO=true CSP_TEAMS_ENABLED=false CSP_HOST=127.0.0.1 CSP_PORT=3017 CSP_CONTACT_PHONE=+49000 CSP_ALLOWED_ORIGINS=http://127.0.0.1:4176 pnpm --filter csp-demo start:api',
      url: 'http://127.0.0.1:3017/health',
      reuseExistingServer: false,
    },
    {
      command:
        'pnpm --filter csp-demo exec vite preview --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_DEMO=true CSP_CONTACT_PHONE=+49000 CSP_ALLOWED_ORIGINS=http://127.0.0.1:4173 pnpm --filter csp-demo start:api',
      url: 'http://127.0.0.1:3001/health',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true pnpm exec tsx tests/helpers/admin-idp.ts',
      url: 'http://127.0.0.1:3020/__control',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_PORT=3019 pnpm exec tsx tests/helpers/admin-oidc-server.ts',
      url: 'http://127.0.0.1:3019/health',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_PORT=3021 pnpm exec tsx tests/helpers/admin-modules-server.ts',
      url: 'http://127.0.0.1:3021/health',
      reuseExistingServer: false,
      // Builds the admin SPA with the test modules before it listens.
      timeout: 120000,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_PORT=3022 pnpm exec tsx tests/helpers/admin-kuma-server.ts',
      url: 'http://127.0.0.1:3022/health',
      reuseExistingServer: false,
      // Builds the admin SPA with the Kuma admin part before it listens.
      timeout: 120000,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_PORT=3023 pnpm exec tsx tests/helpers/admin-chats-server.ts',
      url: 'http://127.0.0.1:3023/health',
      reuseExistingServer: false,
      // Builds the admin SPA with the chats admin part before it listens.
      timeout: 120000,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CHATS_NO_LIVE=1 CSP_ADMIN_CHATS_POLL_SECONDS=5 CSP_PORT=3024 pnpm exec tsx tests/helpers/admin-chats-server.ts',
      url: 'http://127.0.0.1:3024/health',
      reuseExistingServer: false,
      timeout: 120000,
    },
    {
      command:
        'pnpm --filter csp-northstar exec vite preview --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
    },
    {
      command:
        'OTEL_SDK_DISABLED=true CSP_DEMO=true CSP_CONTACT_PHONE=+49000 CSP_PORT=3002 CSP_NAME=Northstar CSP_ALLOWED_ORIGINS=http://127.0.0.1:4174 pnpm --filter csp-northstar start:api',
      url: 'http://127.0.0.1:3002/health',
      reuseExistingServer: false,
    },
  ],
});
