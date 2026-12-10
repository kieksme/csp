import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMe, type Me } from './api.js';
import { createAuthClient, type AuthClient } from './auth.js';
import {
  AccountMenu,
  HomeLink,
  Layout,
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
  | { kind: 'config-error' }
  | { kind: 'loading'; text: 'loadingSession' | 'loadingCallback' }
  | { kind: 'signed-out' }
  | { kind: 'failure'; state: FailureState; retry: 'session' | 'signin' }
  | { kind: 'ready'; me: Me };

const CALLBACK = '/admin/callback';
/** How often the session is checked for a token that needs renewal. */
const SESSION_CHECK_MS = 15000;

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
  path === '/admin' || path === '/admin/' ? 'home' : 'not-found';

const NOTICES: Record<
  FailureState,
  { prefix: string; action: 'retry' | 'login' | 'signOut' | 'relogin' }
> = {
  forbidden: { prefix: 'forbidden', action: 'signOut' },
  'idp-unavailable': { prefix: 'idp', action: 'retry' },
  expired: { prefix: 'expired', action: 'login' },
  'signin-failed': { prefix: 'failed', action: 'relogin' },
  error: { prefix: 'error', action: 'retry' },
};

export function App() {
  const [config, setConfig] = useState<ClientConfig>();
  const [locale, setLocale] = useState(localeOf(undefined));
  const [view, setView] = useState<View>({ kind: 'loading-config' });
  const [path, setPath] = useState(location.pathname);
  const auth = useRef<AuthClient>(undefined);
  const started = useRef(false);

  const loadSession = useCallback(async () => {
    setView({ kind: 'loading', text: 'loadingSession' });
    try {
      const result = await fetchMe(await auth.current!.accessToken());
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
      const response = await fetch('/admin/config.json', {
        cache: 'no-store',
        credentials: 'omit',
      });
      if (response.ok) json = await response.json();
    } catch {
      // Handled below: no valid configuration means no login.
    }
    setLocale(localeOf(json));
    const parsed = parseClientConfig(json);
    if (!parsed) return setView({ kind: 'config-error' });
    setConfig(parsed);
    auth.current = createAuthClient(parsed);
    if (location.pathname !== CALLBACK) return setView({ kind: 'signed-out' });
    setView({ kind: 'loading', text: 'loadingCallback' });
    try {
      await auth.current.completeSignIn(location.href);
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
    document.documentElement.lang = locale === 'en' ? 'en' : 'de';
    document.title = t('admin.ui.title');
  }, [locale, t]);

  // Renews the token before it expires; an unrenewable session ends here.
  const ready = view.kind === 'ready';
  useEffect(() => {
    if (!ready) return;
    const timer = setInterval(() => {
      auth
        .current!.accessToken()
        .catch((error: unknown) => setView(failure(error, 'session')));
    }, SESSION_CHECK_MS);
    return () => clearInterval(timer);
  }, [ready]);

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

  if (view.kind === 'loading-config' || view.kind === 'loading') {
    const text = t(
      view.kind === 'loading' && view.text === 'loadingCallback'
        ? 'admin.ui.loadingCallback'
        : view.kind === 'loading'
          ? 'admin.ui.loadingSession'
          : 'admin.ui.loading',
    );
    return (
      <Layout announcement={text}>
        <p className="loading">{text}</p>
      </Layout>
    );
  }
  if (view.kind === 'config-error') {
    const title = t('admin.ui.config.title');
    return (
      <Layout announcement={title}>
        <Notice
          title={title}
          text={t('admin.ui.config.text')}
          action={button(retry, onRetryConfig)}
        />
      </Layout>
    );
  }
  if (view.kind === 'signed-out') {
    const demo = config?.mode === 'demo';
    const title = t('admin.ui.login.title');
    return (
      <Layout announcement="">
        <Page title={title}>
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
    const { prefix, action } = NOTICES[view.state];
    const title = t(`admin.ui.${prefix}.title`);
    const actions = {
      retry: button(
        retry,
        view.retry === 'session' ? onRetrySession : onSignIn,
      ),
      login: button(t('admin.ui.login.button'), onSignIn),
      relogin: button(t('admin.ui.failed.retry'), onSignIn),
      signOut: button(t('admin.ui.account.signOut'), onSignOut),
    };
    return (
      <Layout announcement={title}>
        <Notice
          title={title}
          text={t(`admin.ui.${prefix}.text`)}
          action={actions[action]}
        />
      </Layout>
    );
  }
  const route = routeOf(path);
  return (
    <Layout
      announcement=""
      account={
        <AccountMenu
          name={view.me.name}
          demo={view.me.demo}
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
