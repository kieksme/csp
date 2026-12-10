import { defineMessages } from '@kieksme/csp-sdk';

export const adminMessages = defineMessages({
  'de-Sie': {
    'admin.error.unauthorized': 'Bitte melden Sie sich erneut an.',
    'admin.error.forbidden': 'Sie haben keinen Zugriff auf diesen Bereich.',
    'admin.error.unavailable':
      'Die Anmeldung ist derzeit nicht verfügbar. Bitte versuchen Sie es später erneut.',
    'admin.error.rateLimited':
      'Zu viele Anfragen. Bitte versuchen Sie es später erneut.',
    'admin.error.storageNotConfigured':
      'Speicher nicht konfiguriert. Bitte wenden Sie sich an Ihren Administrator.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo-Administrator (synthetisch)',
    'admin.ui.title': 'Administration',
    'admin.ui.documentTitle': '{name} – Administration',
    'admin.ui.skip': 'Zum Inhalt springen',
    'admin.ui.loading': 'Wird geladen …',
    'admin.ui.loadingSession': 'Sitzung wird geprüft …',
    'admin.ui.loadingCallback': 'Anmeldung wird abgeschlossen …',
    'admin.ui.login.title': 'Anmeldung',
    'admin.ui.login.intro':
      'Melden Sie sich mit Ihrem Unternehmenskonto an, um die Administration zu öffnen.',
    'admin.ui.login.button': 'Anmelden',
    'admin.ui.login.demoNotice':
      'Demo-Modus: Diese Anmeldung ist synthetisch und gehört nicht in den Produktivbetrieb.',
    'admin.ui.login.demoButton': 'Demo-Anmeldung (synthetisch)',
    'admin.ui.header.demo': 'Demo, synthetische Daten',
    'admin.ui.account.menu': 'Konto',
    'admin.ui.account.provider': 'Anmeldung über {provider}',
    'admin.ui.account.signOut': 'Abmelden',
    'admin.ui.nav.label': 'Hauptnavigation',
    'admin.ui.nav.toggle': 'Navigation',
    'admin.ui.nav.home': 'Startseite',
    'admin.ui.home.empty': 'Noch keine Module installiert',
    'admin.ui.home.emptyText':
      'Sobald Module installiert sind, erscheinen sie hier in der Navigation.',
    'admin.ui.notFound.title': 'Seite nicht gefunden',
    'admin.ui.notFound.text':
      'Diese Seite gibt es in der Administration nicht.',
    'admin.ui.notFound.back': 'Zur Startseite',
    'admin.ui.config.title': 'Konfiguration nicht ladbar',
    'admin.ui.config.text':
      'Die Konfiguration der Administration konnte nicht geladen werden. Bitte versuchen Sie es erneut.',
    'admin.ui.retry': 'Erneut versuchen',
    'admin.ui.notConfigured.title': 'Anmeldung nicht eingerichtet',
    'admin.ui.notConfigured.text':
      'Die Anmeldung ist unvollständig eingerichtet. Bitte wenden Sie sich an Ihr Betriebsteam.',
    'admin.ui.forbidden.title': 'Kein Zugriff',
    'admin.ui.idp.title': 'Anmeldung derzeit nicht verfügbar',
    'admin.ui.expired.title': 'Sitzung abgelaufen',
    'admin.ui.expired.text':
      'Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.',
    'admin.ui.failed.title': 'Anmeldung fehlgeschlagen',
    'admin.ui.failed.text':
      'Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.',
    'admin.ui.failed.retry': 'Erneut anmelden',
    'admin.ui.rateLimited.title': 'Zu viele Anfragen',
    'admin.ui.error.title': 'Etwas ist schiefgelaufen',
    'admin.ui.error.text':
      'Die Anfrage konnte nicht verarbeitet werden. Bitte versuchen Sie es erneut.',
    'admin.ui.home.select': 'Wählen Sie einen Bereich in der Navigation.',
    'admin.ui.module.notConfigured.title': 'Modul nicht konfiguriert',
    'admin.ui.module.notConfigured.text':
      'Für diesen Bereich ist auf dem Server kein Modul eingerichtet. Bitte wenden Sie sich an Ihr Betriebsteam.',
    'admin.ui.module.error.title': 'Bereich nicht darstellbar',
    'admin.ui.module.error.text':
      'Dieser Bereich konnte nicht angezeigt werden. Die übrige Administration ist weiterhin nutzbar.',
    'admin.ui.module.loadFailed':
      'Das Modul „{name}“ konnte nicht geladen werden. Die übrigen Bereiche sind weiterhin verfügbar.',
  },
  'de-Du': {
    'admin.error.unauthorized': 'Bitte melde dich erneut an.',
    'admin.error.forbidden': 'Du hast keinen Zugriff auf diesen Bereich.',
    'admin.error.unavailable':
      'Die Anmeldung ist derzeit nicht verfügbar. Bitte versuche es später erneut.',
    'admin.error.rateLimited':
      'Zu viele Anfragen. Bitte versuche es später erneut.',
    'admin.error.storageNotConfigured':
      'Speicher nicht konfiguriert. Bitte wende dich an deinen Administrator.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo-Administrator (synthetisch)',
    'admin.ui.title': 'Administration',
    'admin.ui.documentTitle': '{name} – Administration',
    'admin.ui.skip': 'Zum Inhalt springen',
    'admin.ui.loading': 'Wird geladen …',
    'admin.ui.loadingSession': 'Sitzung wird geprüft …',
    'admin.ui.loadingCallback': 'Anmeldung wird abgeschlossen …',
    'admin.ui.login.title': 'Anmeldung',
    'admin.ui.login.intro':
      'Melde dich mit deinem Unternehmenskonto an, um die Administration zu öffnen.',
    'admin.ui.login.button': 'Anmelden',
    'admin.ui.login.demoNotice':
      'Demo-Modus: Diese Anmeldung ist synthetisch und gehört nicht in den Produktivbetrieb.',
    'admin.ui.login.demoButton': 'Demo-Anmeldung (synthetisch)',
    'admin.ui.header.demo': 'Demo, synthetische Daten',
    'admin.ui.account.menu': 'Konto',
    'admin.ui.account.provider': 'Anmeldung über {provider}',
    'admin.ui.account.signOut': 'Abmelden',
    'admin.ui.nav.label': 'Hauptnavigation',
    'admin.ui.nav.toggle': 'Navigation',
    'admin.ui.nav.home': 'Startseite',
    'admin.ui.home.empty': 'Noch keine Module installiert',
    'admin.ui.home.emptyText':
      'Sobald Module installiert sind, erscheinen sie hier in der Navigation.',
    'admin.ui.notFound.title': 'Seite nicht gefunden',
    'admin.ui.notFound.text':
      'Diese Seite gibt es in der Administration nicht.',
    'admin.ui.notFound.back': 'Zur Startseite',
    'admin.ui.config.title': 'Konfiguration nicht ladbar',
    'admin.ui.config.text':
      'Die Konfiguration der Administration konnte nicht geladen werden. Bitte versuche es erneut.',
    'admin.ui.retry': 'Erneut versuchen',
    'admin.ui.notConfigured.title': 'Anmeldung nicht eingerichtet',
    'admin.ui.notConfigured.text':
      'Die Anmeldung ist unvollständig eingerichtet. Bitte wende dich an dein Betriebsteam.',
    'admin.ui.forbidden.title': 'Kein Zugriff',
    'admin.ui.idp.title': 'Anmeldung derzeit nicht verfügbar',
    'admin.ui.expired.title': 'Sitzung abgelaufen',
    'admin.ui.expired.text':
      'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.',
    'admin.ui.failed.title': 'Anmeldung fehlgeschlagen',
    'admin.ui.failed.text':
      'Die Anmeldung konnte nicht abgeschlossen werden. Bitte versuche es erneut.',
    'admin.ui.failed.retry': 'Erneut anmelden',
    'admin.ui.rateLimited.title': 'Zu viele Anfragen',
    'admin.ui.error.title': 'Etwas ist schiefgelaufen',
    'admin.ui.error.text':
      'Die Anfrage konnte nicht verarbeitet werden. Bitte versuche es erneut.',
    'admin.ui.home.select': 'Wähle einen Bereich in der Navigation.',
    'admin.ui.module.notConfigured.title': 'Modul nicht konfiguriert',
    'admin.ui.module.notConfigured.text':
      'Für diesen Bereich ist auf dem Server kein Modul eingerichtet. Bitte wende dich an dein Betriebsteam.',
    'admin.ui.module.error.title': 'Bereich nicht darstellbar',
    'admin.ui.module.error.text':
      'Dieser Bereich konnte nicht angezeigt werden. Die übrige Administration ist weiterhin nutzbar.',
    'admin.ui.module.loadFailed':
      'Das Modul „{name}“ konnte nicht geladen werden. Die übrigen Bereiche sind weiterhin verfügbar.',
  },
  en: {
    'admin.error.unauthorized': 'Please sign in again.',
    'admin.error.forbidden': 'You do not have access to this area.',
    'admin.error.unavailable':
      'Sign-in is currently unavailable. Please try again later.',
    'admin.error.rateLimited': 'Too many requests. Please try again later.',
    'admin.error.storageNotConfigured':
      'Storage not configured. Please contact your administrator.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo admin (synthetic)',
    'admin.ui.title': 'Administration',
    'admin.ui.documentTitle': '{name} – Administration',
    'admin.ui.skip': 'Skip to content',
    'admin.ui.loading': 'Loading …',
    'admin.ui.loadingSession': 'Checking your session …',
    'admin.ui.loadingCallback': 'Completing sign-in …',
    'admin.ui.login.title': 'Sign in',
    'admin.ui.login.intro':
      'Sign in with your organisation account to open the administration.',
    'admin.ui.login.button': 'Sign in',
    'admin.ui.login.demoNotice':
      'Demo mode: this sign-in is synthetic and does not belong in production.',
    'admin.ui.login.demoButton': 'Demo sign-in (synthetic)',
    'admin.ui.header.demo': 'Demo, synthetic data',
    'admin.ui.account.menu': 'Account',
    'admin.ui.account.provider': 'Signed in via {provider}',
    'admin.ui.account.signOut': 'Sign out',
    'admin.ui.nav.label': 'Main navigation',
    'admin.ui.nav.toggle': 'Navigation',
    'admin.ui.nav.home': 'Home',
    'admin.ui.home.empty': 'No modules installed yet',
    'admin.ui.home.emptyText':
      'Once modules are installed, they appear here in the navigation.',
    'admin.ui.notFound.title': 'Page not found',
    'admin.ui.notFound.text': 'This page does not exist in the administration.',
    'admin.ui.notFound.back': 'Back to Home',
    'admin.ui.config.title': 'Configuration could not be loaded',
    'admin.ui.config.text':
      'The administration configuration could not be loaded. Please try again.',
    'admin.ui.retry': 'Try again',
    'admin.ui.notConfigured.title': 'Sign-in not set up',
    'admin.ui.notConfigured.text':
      'Sign-in is not completely set up. Please contact your operations team.',
    'admin.ui.forbidden.title': 'No access',
    'admin.ui.idp.title': 'Sign-in currently unavailable',
    'admin.ui.expired.title': 'Session expired',
    'admin.ui.expired.text': 'Your session has expired. Please sign in again.',
    'admin.ui.failed.title': 'Sign-in failed',
    'admin.ui.failed.text':
      'The sign-in could not be completed. Please try again.',
    'admin.ui.failed.retry': 'Sign in again',
    'admin.ui.rateLimited.title': 'Too many requests',
    'admin.ui.error.title': 'Something went wrong',
    'admin.ui.error.text':
      'The request could not be processed. Please try again.',
    'admin.ui.home.select': 'Choose an area in the navigation.',
    'admin.ui.module.notConfigured.title': 'Module not configured',
    'admin.ui.module.notConfigured.text':
      'No module is set up on the server for this area. Please contact your operations team.',
    'admin.ui.module.error.title': 'Area cannot be displayed',
    'admin.ui.module.error.text':
      'This area could not be displayed. The rest of the administration is still usable.',
    'admin.ui.module.loadFailed':
      'The module “{name}” could not be loaded. The other areas are still available.',
  },
});
