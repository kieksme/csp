import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useT } from './i18n.js';

/** Heading that takes the focus when its page appears. */
export function Page({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </>
  );
}

export function Layout({
  name,
  demo,
  account,
  nav,
  children,
}: {
  name?: string;
  demo?: boolean;
  account?: ReactNode;
  nav?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    document.querySelector<HTMLElement>('main h1')?.focus();
  };
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={skip}>
        {t('admin.ui.skip')}
      </a>
      <header className="app-header">
        <p className="app-title">
          <span>{t('admin.ui.title')}</span>
          {name && <span className="app-instance">{name}</span>}
        </p>
        {demo && <span className="badge">{t('admin.ui.header.demo')}</span>}
        {account}
      </header>
      <div className="app-body">
        {nav}
        <main id="main">{children}</main>
      </div>
    </div>
  );
}

/** Loading status; announced by screen readers without moving the focus. */
export function Loading({ text }: { text: string }) {
  return (
    <p className="loading" role="status">
      {text}
    </p>
  );
}

/** Titled message with an optional action; `kind="error"` marks failures. */
export function Notice({
  kind,
  title,
  text,
  action,
}: {
  kind: 'error' | 'info';
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <section className={`notice notice-${kind}`}>
      <Page title={title}>
        <p role={kind === 'error' ? 'alert' : 'status'}>{text}</p>
        {action}
      </Page>
    </section>
  );
}

export function AccountMenu({
  name,
  provider,
  onSignOut,
}: {
  name: string;
  provider: string;
  onSignOut: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) item.current?.focus();
  }, [open]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    setOpen(false);
    trigger.current?.focus();
  };
  // Leaving the menu (Tab away or a click elsewhere) closes it.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  };
  return (
    <div className="account" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={trigger}
        type="button"
        className="account-trigger"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="account-menu"
        onClick={() => setOpen(!open)}
      >
        <span className="sr-only">{t('admin.ui.account.menu')}: </span>
        <span className="account-name">{name}</span>
      </button>
      {open && (
        <div id="account-menu" className="account-menu">
          <p className="account-who">
            <strong>{name}</strong>
            <span>{t('admin.ui.account.provider', { provider })}</span>
          </p>
          <button ref={item} type="button" onClick={onSignOut}>
            {t('admin.ui.account.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Below 48rem the list sits behind a toggle button (CSS decides by width). */
export function Nav({
  route,
  onNavigate,
}: {
  route: 'home' | 'not-found';
  onNavigate: (path: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <nav aria-label={t('admin.ui.nav.label')}>
      <button
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="nav-list"
        onClick={() => setOpen(!open)}
      >
        {t('admin.ui.nav.toggle')}
      </button>
      <ul id="nav-list" data-open={open}>
        <li>
          <HomeLink
            onNavigate={(path) => {
              setOpen(false);
              onNavigate(path);
            }}
            current={route === 'home'}
            label={t('admin.ui.nav.home')}
          />
        </li>
      </ul>
    </nav>
  );
}

export function HomeLink({
  onNavigate,
  current,
  label,
}: {
  onNavigate: (path: string) => void;
  current?: boolean;
  label: string;
}) {
  return (
    <a
      href="/admin/"
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        event.preventDefault();
        onNavigate('/admin/');
      }}
    >
      {label}
    </a>
  );
}
