import { emitAnalytics } from '@kieksme/csp-sdk/browser';
import { cspPlugin } from '../package.json';
import { contactTools } from './tools.js';
import { contactMessages } from './messages.js';
import type { BrowserPlugin, BrowserContext } from '@kieksme/csp-sdk';
/** Tabler Icons "phone" (MIT), https://tabler.io/icons/icon/phone */
function PhoneIcon() {
  return (
    <svg
      className="shrink-0"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2" />
    </svg>
  );
}

function Contact({ config, t }: BrowserContext) {
  return (
    <div className="contact-grid grid grid-cols-[1.2fr_1fr] gap-5 compact:grid-cols-[1fr] compact:gap-3.75">
      <div className="contact-card call-card min-w-0 py-7 px-8 rounded-card compact:p-5.75 flex items-center justify-between gap-5 bg-accent text-accent-ink border-0 [&_a]:inline-flex [&_a]:shrink-0 [&_a]:gap-3 [&_a]:items-center [&_a]:no-underline [&_a]:text-[1.25rem] [&_a]:font-extrabold [&_a]:whitespace-nowrap [&_p]:text-[0.75rem] [&_p]:m-[0_0_calc(var(--spacing)_*_2)] [&_p]:opacity-[1] compact:flex-wrap compact:[&_a]:text-[1.125rem]">
        <div className="flex min-w-0 items-center gap-3">
          <PhoneIcon />
          <div className="min-w-0">
            <p>{config.phoneLabel}</p>
            <span className="hotline-number block font-mono text-lg [overflow-wrap:anywhere]">
              {config.phone}
            </span>
          </div>
        </div>
        <a
          onClick={() => emitAnalytics('CONTACT_CLICK', { channel: 'phone' })}
          href={'tel:' + config.phone.replace(/[^+\d]/g, '')}
        >
          {t('contact.callNow')}{' '}
          <span aria-hidden="true" className="block font-mono text-[0.75rem]">
            ↗
          </span>
        </a>
      </div>
      <div className="contact-card availability py-7 px-8 bg-card border border-line rounded-card compact:p-5.75 [&_strong]:block [&_strong]:text-[1.1875rem] [&_strong]:mb-2 [&_p]:text-muted [&_p]:m-0 [&_p]:text-[0.8125rem]">
        <strong>{t('contact.headline')}</strong>
        <p>{t('contact.text')}</p>
      </div>
    </div>
  );
}
export default {
  id: 'contact',
  sdkVersion: cspPlugin.sdkVersion,
  tools: contactTools,
  messages: contactMessages,
  sections: [
    {
      id: 'contact',
      label: 'contact.section.label',
      title: 'contact.section.title',
      order: 0,
      component: Contact,
    },
  ],
} satisfies BrowserPlugin;
