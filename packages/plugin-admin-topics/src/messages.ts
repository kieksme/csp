import { defineMessages } from '@kieksme/csp-sdk';

export const adminTopicsMessages = defineMessages({
  'de-Sie': {
    'admin-topics.error.invalidQuery':
      'Die Anfrage ist ungültig. Bitte prüfen Sie die Parameter.',
    'admin-topics.error.no_provider':
      'Die Themenklassifikation ist nicht konfiguriert: Das Chat-Plugin hat keinen Modellzugriff.',
    'admin-topics.error.no_budget':
      'Die Themenklassifikation ist nicht konfiguriert: CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET fehlt.',
    'admin-topics.error.chats_missing':
      'Die Themenklassifikation braucht das Plugin admin-chats, es ist nicht installiert.',
    'admin-topics.error.chats_unavailable':
      'Das Plugin admin-chats bietet keine Lese-Schnittstelle für die Themenklassifikation.',
    'admin-topics.error.content_not_stored':
      'Die Themenklassifikation ist nicht verfügbar: admin-chats speichert keine Nachrichtentexte.',
  },
  'de-Du': {
    'admin-topics.error.invalidQuery':
      'Die Anfrage ist ungültig. Bitte prüfe die Parameter.',
    'admin-topics.error.no_provider':
      'Die Themenklassifikation ist nicht konfiguriert: Das Chat-Plugin hat keinen Modellzugriff.',
    'admin-topics.error.no_budget':
      'Die Themenklassifikation ist nicht konfiguriert: CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET fehlt.',
    'admin-topics.error.chats_missing':
      'Die Themenklassifikation braucht das Plugin admin-chats, es ist nicht installiert.',
    'admin-topics.error.chats_unavailable':
      'Das Plugin admin-chats bietet keine Lese-Schnittstelle für die Themenklassifikation.',
    'admin-topics.error.content_not_stored':
      'Die Themenklassifikation ist nicht verfügbar: admin-chats speichert keine Nachrichtentexte.',
  },
  en: {
    'admin-topics.error.invalidQuery':
      'The request is invalid. Please check the parameters.',
    'admin-topics.error.no_provider':
      'Topic classification is not configured: the chat plugin has no model access.',
    'admin-topics.error.no_budget':
      'Topic classification is not configured: CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET is missing.',
    'admin-topics.error.chats_missing':
      'Topic classification needs the admin-chats plugin, which is not installed.',
    'admin-topics.error.chats_unavailable':
      'The admin-chats plugin offers no read interface for topic classification.',
    'admin-topics.error.content_not_stored':
      'Topic classification is unavailable: admin-chats stores no message text.',
  },
});
