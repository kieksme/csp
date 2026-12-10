// Fixture for tests/browser/admin.spec.ts: the real API host with the admin
// plugin in front of a synthetic OIDC provider (`generic` preset). Discovery
// and JWKS are served by an injected fetch; the key pair lives only here.
// `POST /__fixture/tokens` signs tokens for the Playwright mock IdP, which
// the browser reaches via page.route (the issuer host does not exist).
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { createServer } from '../../../packages/core/src/server.js';
import { publicConfig } from '../../../packages/core/src/build.js';
import { createAdminPlugin } from '../../../packages/plugin-admin/src/server.js';

const ISSUER = 'https://idp.example.invalid';
const CLIENT_ID = 'admin-spa';
const ROLE = 'portal-admin';
const port = Number(process.env.CSP_PORT ?? 3019);

const { privateKey, publicKey } = await generateKeyPair('RS256');
const jwk = {
  ...(await exportJWK(publicKey)),
  kid: 'fixture',
  alg: 'RS256',
  use: 'sig',
};
const idp = async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === `${ISSUER}/.well-known/openid-configuration`)
    return Response.json({ issuer: ISSUER, jwks_uri: `${ISSUER}/keys` });
  if (url === `${ISSUER}/keys`) return Response.json({ keys: [jwk] });
  return new Response('not found', { status: 404 });
};

const env = {
  CSP_ADMIN_OIDC_PRESET: 'generic',
  CSP_ADMIN_OIDC_ISSUER: ISSUER,
  CSP_ADMIN_OIDC_CLIENT_ID: CLIENT_ID,
  CSP_ADMIN_REQUIRED_ROLE: ROLE,
};
const app = await createServer({
  config: publicConfig({
    CSP_LOCALE: 'en',
    CSP_DEMO: 'true',
    CSP_CONTACT_PHONE: '+49000',
  }),
  env,
  fetch: idp as typeof fetch,
  plugins: [
    createAdminPlugin({
      assetsDir: new URL(
        '../../../packages/plugin-admin/dist/spa/',
        import.meta.url,
      ),
    }),
  ],
});

const sign = (claims: Record<string, unknown>, expiresIn = '5m') =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
    .setIssuer(ISSUER)
    .setAudience(CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);

app.post('/__fixture/tokens', async (request) => {
  const { subject, name, roles, nonce } = request.body as {
    subject: string;
    name: string;
    roles: string[];
    nonce?: string;
  };
  return {
    access_token: await sign({ sub: subject, name, roles }),
    id_token: await sign({ sub: subject, name, nonce }),
    refresh_token: `refresh-${crypto.randomUUID()}`,
    token_type: 'Bearer',
    expires_in: 300,
  };
});

await app.listen({ port, host: '127.0.0.1' });
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
