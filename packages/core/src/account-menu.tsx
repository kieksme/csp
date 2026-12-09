import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useAccount } from '@kieksme/csp-sdk/browser';
import { intlLocale, type Locale, type Translate } from '@kieksme/csp-sdk';

export function initials(name: string, locale: Locale = 'de-Sie') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const letters =
    parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0]];
  return letters
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase(intlLocale(locale));
}

const iconButton =
  'grid place-items-center w-[36px] h-[36px] rounded-full border border-line [background:none] text-ink p-0 cursor-pointer hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-muted';

/** Tabler Icons "logout" (MIT), inlined so no icon dependency is needed. */
function LogoutIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2" />
      <path d="M9 12h12l-3 -3" />
      <path d="M18 15l3 -3" />
    </svg>
  );
}

/** Left/Right move between the round buttons of the action row (roving focus). */
function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ];
  if (!items.length) return;
  const next = items.indexOf(document.activeElement as HTMLElement) + step;
  event.preventDefault();
  items[(next + items.length) % items.length].focus();
}

/** Menu content: the signed-in name and one row with theme switch and sign-out icon button. */
export function AccountMenuPanel({
  t,
  name,
  dark,
  onToggleTheme,
  onLogout,
}: {
  t: Translate;
  name: string;
  dark: boolean;
  onToggleTheme: () => void;
  /** Omit when the deployment offers no sign-out. */
  onLogout?: () => void;
}) {
  const themeLabel = dark
    ? t('core.shell.themeLight')
    : t('core.shell.themeDark');
  const logoutLabel = t('core.account.logout');
  return (
    <>
      <p className="m-0 px-3 py-2 text-[0.8125rem] font-bold break-words">
        {name}
      </p>
      <div
        className="account-actions flex items-center gap-2 px-3 py-2"
        onKeyDown={moveFocus}
      >
        <button
          type="button"
          role="menuitem"
          className={`account-theme ${iconButton} text-[1.25rem]`}
          aria-label={themeLabel}
          title={themeLabel}
          autoFocus
          onClick={onToggleTheme}
        >
          {dark ? '☀' : '◐'}
        </button>
        {onLogout && (
          <button
            type="button"
            role="menuitem"
            className={`account-logout ${iconButton}`}
            aria-label={logoutLabel}
            title={logoutLabel}
            onClick={onLogout}
          >
            <LogoutIcon />
          </button>
        )}
      </div>
    </>
  );
}

/** Round avatar in the header with a menu for theme and sign-out; hidden when nobody is signed in. */
export function AccountMenu({
  t,
  locale,
  dark,
  onToggleTheme,
}: {
  t: Translate;
  locale: Locale;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setPhotoFailed(false), [account?.photoUrl]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  if (!account) return null;
  const logout = account.logout;
  return (
    <div className="account-menu relative compact:ml-auto" ref={root}>
      <button
        ref={button}
        type="button"
        className="account-button grid place-items-center w-[36px] h-[36px] rounded-full overflow-hidden border border-line bg-accent text-accent-ink text-[0.75rem] font-bold p-0 cursor-pointer"
        aria-label={t('core.account.label', { name: account.name })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {account.photoUrl && !photoFailed ? (
          <img
            className="w-full h-full object-cover"
            src={account.photoUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setPhotoFailed(true)}
          />
        ) : (
          <span aria-hidden="true">{initials(account.name, locale)}</span>
        )}
      </button>
      {open && (
        <div
          className="account-popover absolute right-0 top-[calc(100%_+_8px)] min-w-[200px] max-w-[280px] bg-card text-ink border border-line rounded-card p-2 z-[20] shadow-lg"
          role="menu"
          aria-label={t('core.account.menu')}
        >
          <AccountMenuPanel
            t={t}
            name={account.name}
            dark={dark}
            onToggleTheme={onToggleTheme}
            onLogout={
              logout
                ? () => {
                    setOpen(false);
                    void logout();
                  }
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
}
