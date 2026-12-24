// API for tests/browser/admin.spec.ts (started by playwright.config.ts on
// 127.0.0.1:3019): the real host with the admin plugin, preset keycloak and a
// synthetic issuer. Its fetch maps the issuer to the local mock IdP, so the
// token check runs through the real verifyToken path.
import { createServer } from '../../packages/core/src/server.js';
import { publicConfig } from '../../packages/core/src/build.js';
import { createAdminPlugin } from '../../packages/plugin-admin/src/server.js';

const IDP_PUBLIC = 'https://idp.example.invalid';
const IDP_LOCAL = `http://127.0.0.1:${process.env.CSP_IDP_PORT ?? 3020}`;
const rewrite = (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  return fetch(url.replace(IDP_PUBLIC, IDP_LOCAL), init);
};

const app = await createServer({
  config: publicConfig({
    CSP_LOCALE: 'en',
    CSP_NAME: 'Example Portal',
    CSP_DEMO: 'true',
    CSP_CONTACT_PHONE: '+49000',
  }),
  env: {
    CSP_ADMIN_OIDC_PRESET: 'keycloak',
    CSP_ADMIN_OIDC_ISSUER: `${IDP_PUBLIC}/realms/test`,
    CSP_ADMIN_OIDC_CLIENT_ID: 'admin-spa',
    CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
  },
  fetch: rewrite as typeof fetch,
  plugins: [
    createAdminPlugin({
      assetsDir: new URL(
        '../../packages/plugin-admin/dist/spa/',
        import.meta.url,
      ),
    }),
  ],
});
await app.listen({
  port: Number(process.env.CSP_PORT ?? 3019),
  host: '127.0.0.1',
});
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
