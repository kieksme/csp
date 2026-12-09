import { defineMessages } from '@kieksme/csp-sdk';

export const adminMessages = defineMessages({
  'de-Sie': {
    'admin.error.unauthorized': 'Bitte melden Sie sich erneut an.',
    'admin.error.forbidden': 'Sie haben keinen Zugriff auf diesen Bereich.',
    'admin.error.unavailable':
      'Die Anmeldung ist derzeit nicht verfügbar. Bitte versuchen Sie es später erneut.',
    'admin.error.rateLimited':
      'Zu viele Anfragen. Bitte versuchen Sie es später erneut.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo-Administrator (synthetisch)',
  },
  'de-Du': {
    'admin.error.unauthorized': 'Bitte melde dich erneut an.',
    'admin.error.forbidden': 'Du hast keinen Zugriff auf diesen Bereich.',
    'admin.error.unavailable':
      'Die Anmeldung ist derzeit nicht verfügbar. Bitte versuche es später erneut.',
    'admin.error.rateLimited':
      'Zu viele Anfragen. Bitte versuche es später erneut.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo-Administrator (synthetisch)',
  },
  en: {
    'admin.error.unauthorized': 'Please sign in again.',
    'admin.error.forbidden': 'You do not have access to this area.',
    'admin.error.unavailable':
      'Sign-in is currently unavailable. Please try again later.',
    'admin.error.rateLimited': 'Too many requests. Please try again later.',
    'admin.user.default': 'Administrator',
    'admin.user.demo': 'Demo admin (synthetic)',
  },
});
