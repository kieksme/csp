import { defineMessages } from '@kieksme/csp-sdk';

/**
 * Core strings: portal shell, instance defaults and texts that instance repos
 * need for their own build scripts (session banner, OG image, Teams manifest).
 * `{brand}` is the instance name from `branding.name`.
 */
export const coreMessages = defineMessages({
  'de-Sie': {
    'core.error.badRequest': 'Ungültige Anfrage',
    'core.error.unavailable': 'Service derzeit nicht verfügbar',
    'core.mcp.unavailable': 'Daten derzeit nicht verfügbar.',
    'core.default.tagline': 'Ihr direkter Draht zum {brand} Service-Team.',
    'core.default.description':
      'Das Kundenportal für {brand}: Support, Bereitschaften, Systemstatus und Serviceinformationen.',
    'core.default.contactLabel': '{brand} Support-Hotline',
    'core.shell.skipToContent': 'Zum Inhalt springen',
    'core.shell.mainNav': 'Hauptnavigation',
    'core.shell.themeLight': 'Helles Design aktivieren',
    'core.shell.themeDark': 'Dunkles Design aktivieren',
    'core.shell.demoBar':
      'DEMO · Alle Personen, Kontakte und Meldungen sind synthetisch.',
    'core.shell.offlineBar':
      'Offline · Hilfe und Kontakt sind verfügbar. Live-Daten können nicht aktualisiert werden.',
    'core.shell.eyebrow': 'KUNDENPORTAL',
    'core.shell.heroNote': 'Ein Kontakt. Klare Antworten. Kurze Wege.',
    'core.shell.heroOps': 'OPS',
    'core.shell.heroSupport': '/ SUPPORT',
    'core.shell.footerTagline': 'Direkt verbunden mit Ihrem Operations-Team.',
    'core.shell.backToTop': 'Nach oben ↑',
    'core.shell.version': 'Version {version}',
    'core.account.label': 'Konto: {name}',
    'core.account.menu': 'Konto',
    'core.account.logout': 'Abmelden',
    'core.session.expired': 'Ihre Anmeldung ist abgelaufen.',
    'core.session.signIn': 'Erneut anmelden',
    'core.session.signOut': 'Abmelden',
    'core.session.renew': 'Bitte erneuern Sie Ihre Portal-Anmeldung.',
    'core.og.alt': '{title} – Support, Bereitschaften und Systemstatus',
    'core.og.headline': 'Service Portal',
    'core.og.subline': 'Support · Bereitschaften · Systemstatus',
    'core.teams.descriptionShort': 'Portal-Chats beobachten und übernehmen',
    'core.teams.descriptionFull':
      'Spiegelt Portal-Gespräche in einen konfigurierten Support-Channel. Support-Mitarbeitende können Gespräche übernehmen, zurückgeben und abschließen.',
  },
  'de-Du': {
    'core.error.badRequest': 'Ungültige Anfrage',
    'core.error.unavailable': 'Service derzeit nicht verfügbar',
    'core.mcp.unavailable': 'Daten derzeit nicht verfügbar.',
    'core.default.tagline': 'Dein direkter Draht zum {brand} Service-Team.',
    'core.default.description':
      'Das Kundenportal für {brand}: Support, Bereitschaften, Systemstatus und Serviceinformationen.',
    'core.default.contactLabel': '{brand} Support-Hotline',
    'core.shell.skipToContent': 'Zum Inhalt springen',
    'core.shell.mainNav': 'Hauptnavigation',
    'core.shell.themeLight': 'Helles Design aktivieren',
    'core.shell.themeDark': 'Dunkles Design aktivieren',
    'core.shell.demoBar':
      'DEMO · Alle Personen, Kontakte und Meldungen sind synthetisch.',
    'core.shell.offlineBar':
      'Offline · Hilfe und Kontakt sind verfügbar. Live-Daten können nicht aktualisiert werden.',
    'core.shell.eyebrow': 'KUNDENPORTAL',
    'core.shell.heroNote': 'Ein Kontakt. Klare Antworten. Kurze Wege.',
    'core.shell.heroOps': 'OPS',
    'core.shell.heroSupport': '/ SUPPORT',
    'core.shell.footerTagline': 'Direkt verbunden mit deinem Operations-Team.',
    'core.shell.backToTop': 'Nach oben ↑',
    'core.shell.version': 'Version {version}',
    'core.account.label': 'Konto: {name}',
    'core.account.menu': 'Konto',
    'core.account.logout': 'Abmelden',
    'core.session.expired': 'Deine Anmeldung ist abgelaufen.',
    'core.session.signIn': 'Erneut anmelden',
    'core.session.signOut': 'Abmelden',
    'core.session.renew': 'Bitte erneuere deine Portal-Anmeldung.',
    'core.og.alt': '{title} – Support, Bereitschaften und Systemstatus',
    'core.og.headline': 'Service Portal',
    'core.og.subline': 'Support · Bereitschaften · Systemstatus',
    'core.teams.descriptionShort': 'Portal-Chats beobachten und übernehmen',
    'core.teams.descriptionFull':
      'Spiegelt Portal-Gespräche in einen konfigurierten Support-Channel. Support-Mitarbeitende können Gespräche übernehmen, zurückgeben und abschließen.',
  },
  en: {
    'core.error.badRequest': 'Invalid request',
    'core.error.unavailable': 'Service currently unavailable',
    'core.mcp.unavailable': 'Data currently unavailable.',
    'core.default.tagline': 'Your direct line to the {brand} service team.',
    'core.default.description':
      'The customer portal for {brand}: support, on-call duty, system status and service information.',
    'core.default.contactLabel': '{brand} support hotline',
    'core.shell.skipToContent': 'Skip to content',
    'core.shell.mainNav': 'Main navigation',
    'core.shell.themeLight': 'Switch to light theme',
    'core.shell.themeDark': 'Switch to dark theme',
    'core.shell.demoBar':
      'DEMO · All people, contacts and notices are synthetic.',
    'core.shell.offlineBar':
      'Offline · Help and contact are available. Live data cannot be updated.',
    'core.shell.eyebrow': 'CUSTOMER SERVICE PORTAL',
    'core.shell.heroNote': 'One contact. Clear answers. Short paths.',
    'core.shell.heroOps': 'OPS',
    'core.shell.heroSupport': '/ SUPPORT',
    'core.shell.footerTagline': 'Directly connected to your operations team.',
    'core.shell.backToTop': 'Back to top ↑',
    'core.shell.version': 'Version {version}',
    'core.account.label': 'Account: {name}',
    'core.account.menu': 'Account',
    'core.account.logout': 'Sign out',
    'core.session.expired': 'Your session has expired.',
    'core.session.signIn': 'Sign in again',
    'core.session.signOut': 'Sign out',
    'core.session.renew': 'Please renew your portal sign-in.',
    'core.og.alt': '{title} – support, on-call duty and system status',
    'core.og.headline': 'Service Portal',
    'core.og.subline': 'Support · On-call · System status',
    'core.teams.descriptionShort': 'Watch and take over portal chats',
    'core.teams.descriptionFull':
      'Mirrors portal conversations into a configured support channel. Support staff can take over, hand back and close conversations.',
  },
});
