import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_LOCALE, htmlLang } from '@kieksme/csp-sdk';
import { fetchMe, type Me } from './api.js';
import { createAuthClient, type AuthClient } from './auth.js';
import {
  AccountMenu,
  HomeLink,
  Layout,
  Loading,
  Nav,
  Notice,
  Page,
} from './components.js';
import {
  localeOf,
  parseClientConfig,
  type ClientConfig,
} from './client-config.js';
import { I18nContext, translatorFor, useT } from './i18n.js';
import { AuthError, type FailureState } from './status.js';

type View =
  | { kind: 'loading-config' }
  | { kind: 'config-unavailable' }
  | { kind: 'not-configured' }
  | { kind: 'loading'; text: 'loadingSession' | 'loadingCallback' }
  | { kind: 'signed-out' }
  | { kind: 'failure'; state: FailureState; retry: 'session' | 'signin' }
  | { kind: 'ready'; me: Me };

const CALLBACK = '/admin/auth/callback';

const failure = (
  error: unknown,
  retry: 'session' | 'signin',
  fallback: FailureState = 'error',
): View => ({
  kind: 'failure',
  state: error instanceof AuthError ? error.state : fallback,
  retry,
});

const routeOf = (path: string) =>
  path === '/admin' || path === '/admin/' || path === '/admin/index.html'
    ? 'home'
    : 'not-found';

/** Texts of the failure screens; the server's own messages are reused. */
const NOTICES: Record<
  Exclude<FailureState, 'expired'>,
  { title: string; text: string; action: 'retry' | 'relogin' | 'signOut' }
> = {
  forbidden: {
    title: 'admin.ui.forbidden.title',
    text: 'admin.error.forbidden',
    action: 'signOut',
  },
  'idp-unavailable': {
    title: 'admin.ui.idp.title',
    text: 'admin.error.unavailable',
    action: 'retry',
  },
  'signin-failed': {
    title: 'admin.ui.failed.title',
    text: 'admin.ui.failed.text',
    action: 'relogin',
  },
  'rate-limited': {
    title: 'admin.ui.rateLimited.title',
    text: 'admin.error.rateLimited',
    action: 'retry',
  },
  error: {
    title: 'admin.ui.error.title',
    text: 'admin.ui.error.text',
    action: 'retry',
  },
};

export function App() {
  const [config, setConfig] = useState<ClientConfig>();
  const [locale, setLocale] = useState(DEFAULT_LOCALE);
  const [view, setView] = useState<View>({ kind: 'loading-config' });
  const [path, setPath] = useState(location.pathname);
  const auth = useRef<AuthClient>(undefined);
  const started = useRef(false);

  const loadSession = useCallback(async () => {
    setView({ kind: 'loading', text: 'loadingSession' });
    try {
      const result = await fetchMe(await auth.current!.accessToken());
      // The API rejected the token: drop it so a reload does not restore it.
      if ('failure' in result && result.failure === 'expired')
        await auth.current!.discard();
      setView(
        'me' in result
          ? { kind: 'ready', me: result.me }
          : { kind: 'failure', state: result.failure, retry: 'session' },
      );
    } catch (error) {
      setView(failure(error, 'session'));
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setView({ kind: 'loading-config' });
    let json: unknown;
    try {
      const response = await fetch('/admin/client-config.json', {
        cache: 'no-store',
        credentials: 'omit',
      });
      if (!response.ok) throw new Error('Configuration not available');
      json = await response.json();
    } catch {
      return setView({ kind: 'config-unavailable' });
    }
    setLocale(localeOf(json, DEFAULT_LOCALE));
    const parsed = parseClientConfig(json);
    if (!parsed) return setView({ kind: 'not-configured' });
    setConfig(parsed);
    const client = createAuthClient(parsed);
    auth.current = client;
    // A renewal that fails in the background ends the session.
    client.onSessionLost((state) =>
      setView((current) =>
        current.kind === 'ready'
          ? { kind: 'failure', state, retry: 'session' }
          : current,
      ),
    );
    if (location.pathname !== CALLBACK) {
      if (await client.restore()) return loadSession();
      return setView({ kind: 'signed-out' });
    }
    setView({ kind: 'loading', text: 'loadingCallback' });
    try {
      await client.completeSignIn(location.href);
    } catch (error) {
      history.replaceState(null, '', '/admin/');
      setPath('/admin/');
      return setView(failure(error, 'signin', 'signin-failed'));
    }
    // Removes code and state from the address bar.
    history.replaceState(null, '', '/admin/');
    setPath('/admin/');
    await loadSession();
  }, [loadSession]);

  useEffect(() => {
    // The callback must be processed exactly once.
    if (started.current) return;
    started.current = true;
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const t = translatorFor(locale);
  useEffect(() => {
    document.documentElement.lang = htmlLang(locale);
    document.title = config
      ? t('admin.ui.documentTitle', { name: config.name })
      : t('admin.ui.title');
  }, [locale, config, t]);

  const signIn = async () => {
    try {
      await auth.current!.signIn();
    } catch (error) {
      return setView(failure(error, 'signin'));
    }
    // Demo sign-in is local; OIDC has left the page by now.
    if (config?.mode === 'demo') await loadSession();
  };
  const signOut = async () => {
    try {
      await auth.current!.signOut();
    } catch {
      // The local session is dropped either way.
    }
    setView({ kind: 'signed-out' });
  };
  const navigate = (to: string) => {
    history.pushState(null, '', to);
    setPath(to);
  };

  return (
    <I18nContext.Provider value={t}>
      <Screen
        view={view}
        config={config}
        path={path}
        onRetryConfig={loadConfig}
        onRetrySession={loadSession}
        onSignIn={signIn}
        onSignOut={signOut}
        onNavigate={navigate}
      />
    </I18nContext.Provider>
  );
}

function Screen({
  view,
  config,
  path,
  onRetryConfig,
  onRetrySession,
  onSignIn,
  onSignOut,
  onNavigate,
}: {
  view: View;
  config?: ClientConfig;
  path: string;
  onRetryConfig: () => void;
  onRetrySession: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onNavigate: (path: string) => void;
}) {
  const t = useT();
  const button = (label: string, action: () => void) => (
    <button type="button" className="primary" onClick={action}>
      {label}
    </button>
  );
  const retry = t('admin.ui.retry');
  const frame = { name: config?.name, demo: config?.mode === 'demo' };

  if (view.kind === 'loading-config' || view.kind === 'loading')
    return (
      <Layout {...frame}>
        <Loading
          text={t(
            view.kind === 'loading'
              ? `admin.ui.${view.text}`
              : 'admin.ui.loading',
          )}
        />
      </Layout>
    );
  if (view.kind === 'config-unavailable')
    return (
      <Layout {...frame}>
        <Notice
          kind="error"
          title={t('admin.ui.config.title')}
          text={t('admin.ui.config.text')}
          action={button(retry, onRetryConfig)}
        />
      </Layout>
    );
  // Invalid configuration: no login is offered, a retry would not help.
  if (view.kind === 'not-configured')
    return (
      <Layout {...frame}>
        <Notice
          kind="error"
          title={t('admin.ui.notConfigured.title')}
          text={t('admin.ui.notConfigured.text')}
        />
      </Layout>
    );
  if (
    view.kind === 'signed-out' ||
    (view.kind === 'failure' && view.state === 'expired')
  ) {
    const demo = config?.mode === 'demo';
    return (
      <Layout {...frame}>
        {view.kind === 'failure' && (
          <div className="expired" role="status">
            <strong>{t('admin.ui.expired.title')}</strong>
            <span>{t('admin.ui.expired.text')}</span>
          </div>
        )}
        <Page title={t('admin.ui.login.title')}>
          <p>{t('admin.ui.login.intro')}</p>
          {demo && (
            <p className="demo-notice">{t('admin.ui.login.demoNotice')}</p>
          )}
          {button(
            t(demo ? 'admin.ui.login.demoButton' : 'admin.ui.login.button'),
            onSignIn,
          )}
        </Page>
      </Layout>
    );
  }
  if (view.kind === 'failure') {
    const notice = NOTICES[view.state as keyof typeof NOTICES];
    const actions = {
      retry: button(
        retry,
        view.retry === 'session' ? onRetrySession : onSignIn,
      ),
      relogin: button(t('admin.ui.failed.retry'), onSignIn),
      signOut: button(t('admin.ui.account.signOut'), onSignOut),
    };
    return (
      <Layout {...frame}>
        <Notice
          kind="error"
          title={t(notice.title)}
          text={t(notice.text)}
          action={actions[notice.action]}
        />
      </Layout>
    );
  }
  const route = routeOf(path);
  return (
    <Layout
      {...frame}
      account={
        <AccountMenu
          name={view.me.name}
          provider={view.me.provider}
          onSignOut={onSignOut}
        />
      }
      nav={<Nav route={route} onNavigate={onNavigate} />}
    >
      {route === 'home' ? (
        <Page key="home" title={t('admin.ui.nav.home')}>
          <section className="empty">
            <h2>{t('admin.ui.home.empty')}</h2>
            <p>{t('admin.ui.home.emptyText')}</p>
          </section>
        </Page>
      ) : (
        <Page key="not-found" title={t('admin.ui.notFound.title')}>
          <p>{t('admin.ui.notFound.text')}</p>
          <HomeLink
            onNavigate={onNavigate}
            label={t('admin.ui.notFound.back')}
          />
        </Page>
      )}
    </Layout>
  );
}
