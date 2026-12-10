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
  announcement,
  account,
  nav,
  children,
}: {
  announcement: string;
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
        <span className="app-title">{t('admin.ui.title')}</span>
        {account}
      </header>
      <div className="app-body">
        {nav}
        <main id="main">
          <div className="sr-only" role="status" aria-live="polite">
            {announcement}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

export function Notice({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <Page title={title}>
      <p>{text}</p>
      {action}
    </Page>
  );
}

export function AccountMenu({
  name,
  demo,
  onSignOut,
}: {
  name: string;
  demo: boolean;
  onSignOut: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) item.current?.focus();
  }, [open]);
  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) close(true);
  };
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
        aria-controls="account-menu"
        onClick={() => setOpen(!open)}
      >
        <span className="sr-only">{t('admin.ui.account.menu')}: </span>
        <span className="account-name">{name}</span>
        {demo && <span className="badge">{t('admin.ui.account.demo')}</span>}
      </button>
      {open && (
        <div id="account-menu" className="account-menu">
          <button ref={item} type="button" onClick={onSignOut}>
            {t('admin.ui.account.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

export function Nav({
  route,
  onNavigate,
}: {
  route: 'home' | 'not-found';
  onNavigate: (path: string) => void;
}) {
  const t = useT();
  return (
    <nav aria-label={t('admin.ui.nav.label')}>
      <ul>
        <li>
          <HomeLink
            onNavigate={onNavigate}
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
