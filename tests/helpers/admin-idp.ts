// Mock identity provider for tests/browser/admin.spec.ts (started by
// playwright.config.ts on 127.0.0.1:3020). The browser reaches it through
// page.route (the public name https://idp.example.invalid does not exist);
// the OIDC API fixture reaches it through a rewriting fetch. The key pair is
// generated at start; nothing secret is checked in.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

const PORT = Number(process.env.CSP_IDP_PORT ?? 3020);
const IDP_PUBLIC = 'https://idp.example.invalid';
const ISSUER = `${IDP_PUBLIC}/realms/test`;
const OIDC_PATH = '/realms/test/protocol/openid-connect';
const CLIENT_ID = 'admin-spa';
const identities = {
  admin: { sub: 'ada', name: 'Ada Example', roles: ['portal-admin'] },
  guest: { sub: 'guest', name: 'Guest Example', roles: [] as string[] },
};

const { privateKey, publicKey } = await generateKeyPair('RS256');
const jwk = {
  ...(await exportJWK(publicKey)),
  kid: 'mock',
  alg: 'RS256',
  use: 'sig',
};
const sign = (claims: Record<string, unknown>) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'mock' })
    .setIssuer(ISSUER)
    .setAudience(CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);

/** What the test steers (`POST /__control`) and what the IdP saw. */
const state = {
  identity: 'admin' as keyof typeof identities,
  authorizeError: false,
  authorize: [] as string[],
  logout: [] as string[],
  tokens: [] as string[],
};
const codes = new Map<string, { challenge: string; nonce: string }>();
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
};

const json = (
  res: import('node:http').ServerResponse,
  body: unknown,
  status = 200,
) => {
  res
    .writeHead(status, { ...cors, 'content-type': 'application/json' })
    .end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const { pathname, searchParams: q } = url;

  if (pathname === '/__control') {
    if (req.method === 'POST') {
      const { reset, ...patch } = JSON.parse(body || '{}');
      if (reset)
        Object.assign(state, {
          identity: 'admin',
          authorizeError: false,
          authorize: [],
          logout: [],
          tokens: [],
        });
      Object.assign(state, patch);
    }
    return json(res, state);
  }
  if (pathname === '/realms/test/.well-known/openid-configuration')
    return json(res, {
      issuer: ISSUER,
      authorization_endpoint: `${IDP_PUBLIC}${OIDC_PATH}/auth`,
      token_endpoint: `${IDP_PUBLIC}${OIDC_PATH}/token`,
      end_session_endpoint: `${IDP_PUBLIC}${OIDC_PATH}/logout`,
      jwks_uri: `${IDP_PUBLIC}${OIDC_PATH}/certs`,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
    });
  if (pathname === `${OIDC_PATH}/certs`) return json(res, { keys: [jwk] });
  if (pathname === `${OIDC_PATH}/auth`) {
    state.authorize.push(url.search);
    const redirect = new URL(q.get('redirect_uri')!);
    if (state.authorizeError)
      redirect.searchParams.set('error', 'access_denied');
    else {
      const code = randomUUID();
      codes.set(code, {
        challenge: q.get('code_challenge') ?? '',
        nonce: q.get('nonce') ?? '',
      });
      redirect.searchParams.set('code', code);
    }
    redirect.searchParams.set('state', q.get('state')!);
    return void res.writeHead(302, { ...cors, location: redirect.href }).end();
  }
  if (pathname === `${OIDC_PATH}/token`) {
    const form = new URLSearchParams(body);
    const entry = codes.get(form.get('code') ?? '');
    const verifier = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url');
    // PKCE S256 and the one-time code are enforced like a real provider would.
    if (!entry || entry.challenge !== verifier)
      return json(res, { error: 'invalid_grant' }, 400);
    codes.delete(form.get('code')!);
    const { sub, name, roles } = identities[state.identity];
    const tokens = {
      access_token: await sign({ sub, name, realm_access: { roles } }),
      id_token: await sign({ sub, name, nonce: entry.nonce }),
      refresh_token: `refresh-${randomUUID()}`,
      token_type: 'Bearer',
      expires_in: 300,
    };
    state.tokens.push(tokens.access_token, tokens.refresh_token);
    return json(res, tokens);
  }
  if (pathname === `${OIDC_PATH}/logout`) {
    state.logout.push(url.search);
    return void res
      .writeHead(302, {
        ...cors,
        location: q.get('post_logout_redirect_uri') ?? '/',
      })
      .end();
  }
  res.writeHead(404, cors).end();
}).listen(PORT, '127.0.0.1');
