import {
  UserManager,
  WebStorageStateStore,
  type UserManagerSettings,
} from 'oidc-client-ts';
import { ADMIN_DEMO_TOKEN } from '../../src/demo-token.js';
import type { ClientConfig } from './client-config.js';
import { AuthError, classifyAuthError, type FailureState } from './status.js';

export interface AuthClient {
  /** True when a still usable session was restored (OIDC, after a reload). */
  restore(): Promise<boolean>;
  /** Demo: signs in locally. OIDC: redirects to the identity provider. */
  signIn(): Promise<void>;
  /** Handles the return from the identity provider. */
  completeSignIn(url: string): Promise<void>;
  /** Current access token, renewed when needed. Throws `AuthError`. */
  accessToken(): Promise<string>;
  /** Drops the session; with an `end_session_endpoint` it redirects to it. */
  signOut(): Promise<void>;
  /** Forgets the local session without contacting the identity provider. */
  discard(): Promise<void>;
  /** Background renewal failed or the token ran out: the session is gone. */
  onSessionLost(handler: (state: FailureState) => void): void;
}

/**
 * Settings of the OIDC client. Both stores use `sessionStorage` (tab bound,
 * survives a reload, never `localStorage`; the library default for the state
 * store would be `localStorage`).
 */
export function userManagerSettings(
  config: Extract<ClientConfig, { mode: 'oidc' }>,
  origin: string,
  storage: Storage,
): UserManagerSettings {
  return {
    authority: config.issuer,
    client_id: config.clientId,
    scope: config.scope,
    response_type: 'code',
    redirect_uri: `${origin}/admin/auth/callback`,
    post_logout_redirect_uri: `${origin}/admin/`,
    userStore: new WebStorageStateStore({ store: storage }),
    stateStore: new WebStorageStateStore({ store: storage }),
    automaticSilentRenew: true,
    loadUserInfo: false,
  };
}

/** The demo token lives in memory only. */
function demoClient(): AuthClient {
  let signedIn = false;
  return {
    async restore() {
      return false;
    },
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
    async discard() {
      signedIn = false;
    },
    onSessionLost() {},
  };
}

function oidcClient(
  config: Extract<ClientConfig, { mode: 'oidc' }>,
): AuthClient {
  const manager = new UserManager(
    userManagerSettings(config, location.origin, sessionStorage),
  );
  return {
    async restore() {
      const user = await manager.getUser();
      return !!user && (!user.expired || !!user.refresh_token);
    },
    async signIn() {
      try {
        await manager.signinRedirect();
      } catch (error) {
        throw new AuthError(classifyAuthError(error, 'start'));
      }
    },
    async completeSignIn(url) {
      try {
        await manager.signinCallback(url);
      } catch (error) {
        throw new AuthError(classifyAuthError(error, 'callback'));
      }
    },
    async accessToken() {
      const user = await manager.getUser();
      if (!user) throw new AuthError('expired');
      if (!user.expired) return user.access_token;
      // Refresh-token grant only: without one signinSilent would need an iframe.
      if (!user.refresh_token) throw new AuthError('expired');
      try {
        const renewed = await manager.signinSilent();
        if (renewed) return renewed.access_token;
      } catch (error) {
        throw new AuthError(classifyAuthError(error, 'refresh'));
      }
      throw new AuthError('expired');
    },
    async signOut() {
      try {
        await manager.signoutRedirect();
      } catch {
        // No end_session_endpoint or the IdP is unreachable: sign out locally.
        await manager.removeUser();
      }
    },
    async discard() {
      await manager.removeUser();
    },
    onSessionLost(handler) {
      const lost = (state: FailureState) => {
        void manager.removeUser().finally(() => handler(state));
      };
      manager.events.addAccessTokenExpired(() => lost('expired'));
      manager.events.addSilentRenewError((error) => {
        // Without a refresh token the library tries an iframe (blocked by the
        // CSP) one minute early; the token is still valid until it expires.
        void manager.getUser().then((user) => {
          if (user && !user.expired && !user.refresh_token) return;
          lost(classifyAuthError(error, 'refresh'));
        });
      });
    },
  };
}

export const createAuthClient = (config: ClientConfig): AuthClient =>
  config.mode === 'demo' ? demoClient() : oidcClient(config);
