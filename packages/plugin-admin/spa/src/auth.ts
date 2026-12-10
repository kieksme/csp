import {
  InMemoryWebStorage,
  UserManager,
  WebStorageStateStore,
  type UserManagerSettings,
} from 'oidc-client-ts';
import { ADMIN_DEMO_TOKEN } from '../src/demo-token.js';
import type { ClientConfig } from './client-config.js';
import { AuthError, classifyAuthError } from './status.js';

/** Renew when the access token is about to expire. */
const RENEW_SKEW_SECONDS = 30;

export interface AuthClient {
  /** Demo: signs in locally. OIDC: redirects to the identity provider. */
  signIn(): Promise<void>;
  /** Handles the return from the identity provider. */
  completeSignIn(url: string): Promise<void>;
  /** Current access token, renewed when needed. Throws `AuthError`. */
  accessToken(): Promise<string>;
  /** Drops the session; with an `end_session_endpoint` it redirects to it. */
  signOut(): Promise<void>;
}

/**
 * Settings of the OIDC client. Tokens stay in memory (`user`); only the short
 * lived sign-in state (PKCE verifier, `state`) uses the given state storage.
 */
export function userManagerSettings(
  config: Extract<ClientConfig, { mode: 'oidc' }>,
  origin: string,
  storages: { user: Storage; state: Storage },
): UserManagerSettings {
  return {
    authority: config.issuer,
    client_id: config.clientId,
    scope: config.scope,
    response_type: 'code',
    redirect_uri: `${origin}/admin/callback`,
    post_logout_redirect_uri: `${origin}/admin/`,
    userStore: new WebStorageStateStore({ store: storages.user }),
    stateStore: new WebStorageStateStore({ store: storages.state }),
    automaticSilentRenew: false,
    monitorSession: false,
    loadUserInfo: false,
  };
}

function demoClient(): AuthClient {
  let signedIn = false;
  return {
    async signIn() {
      signedIn = true;
    },
    async completeSignIn() {},
    async accessToken() {
      if (!signedIn) throw new AuthError('expired');
      return ADMIN_DEMO_TOKEN;
    },
    async signOut() {
      signedIn = false;
    },
  };
}

function oidcClient(
  config: Extract<ClientConfig, { mode: 'oidc' }>,
): AuthClient {
  const manager = new UserManager(
    userManagerSettings(config, location.origin, {
      user: new InMemoryWebStorage(),
      state: sessionStorage,
    }),
  );
  return {
    async signIn() {
      try {
        await manager.signinRedirect();
      } catch (error) {
        throw new AuthError(classifyAuthError(error, 'start'));
      }
    },
    async completeSignIn(url) {
      try {
        await manager.signinRedirectCallback(url);
      } catch (error) {
        throw new AuthError(classifyAuthError(error, 'callback'));
      }
    },
    async accessToken() {
      let user = await manager.getUser();
      if (!user) throw new AuthError('expired');
      if ((user.expires_in ?? Infinity) <= RENEW_SKEW_SECONDS) {
        // Refresh-token grant only: without one signinSilent would use an iframe.
        if (!user.refresh_token) throw new AuthError('expired');
        try {
          user = await manager.signinSilent();
        } catch (error) {
          throw new AuthError(classifyAuthError(error, 'refresh'));
        }
        if (!user) throw new AuthError('expired');
      }
      return user.access_token;
    },
    async signOut() {
      const endpoint = await manager.metadataService
        .getEndSessionEndpoint()
        .catch(() => undefined);
      // The redirect sends the stored ID token as `id_token_hint` and drops the user.
      if (endpoint) await manager.signoutRedirect();
      else await manager.removeUser();
    },
  };
}

export const createAuthClient = (config: ClientConfig): AuthClient =>
  config.mode === 'demo' ? demoClient() : oidcClient(config);
