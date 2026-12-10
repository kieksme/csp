import { defineMessages } from '@kieksme/csp-sdk';

// Texts of the admin part only; the public texts live in `messages.ts`.
const de = {
  'kuma.admin.nav': 'Status',
  'kuma.admin.heading': 'Systemstatus',
  'kuma.admin.loading': 'Status wird geladen …',
  'kuma.admin.overall': 'Gesamtstatus: {state}',
  'kuma.admin.monitors': 'Monitore',
  'kuma.admin.status.up': 'Verfügbar',
  'kuma.admin.status.down': 'Störung',
  'kuma.admin.status.maintenance': 'Wartung',
  'kuma.admin.status.unknown': 'Unbekannt',
  'kuma.admin.uptime': '{percent} % / 24 h',
  'kuma.admin.incident': 'Aktueller Vorfall',
  'kuma.admin.updatedAt': 'Datenstand: {time}',
  'kuma.admin.noData': 'Noch keine Daten',
  'kuma.admin.stale':
    'Daten veraltet: Der letzte Abruf der Statusseite ist fehlgeschlagen.',
  'kuma.admin.connection.connecting': 'Verbindung: wird aufgebaut …',
  'kuma.admin.connection.live': 'Verbindung: live',
  'kuma.admin.connection.offline':
    'Keine Live-Verbindung. Aktualisierung per Abfrage alle {seconds} Sekunden.',
  'kuma.admin.error':
    'Der Status konnte nicht abgerufen werden. Angezeigt wird der letzte bekannte Zustand.',
  'kuma.admin.errorEmpty': 'Der Status konnte nicht abgerufen werden.',
  'kuma.admin.notConfigured': 'Statusquelle nicht konfiguriert',
  'kuma.admin.notConfiguredText':
    'Für diese Instanz ist keine Kuma-Statusseite eingerichtet.',
  'kuma.admin.announce': '{name}: {state}',
};

export const kumaAdminMessages = defineMessages({
  'de-Sie': de,
  'de-Du': de,
  en: {
    'kuma.admin.nav': 'Status',
    'kuma.admin.heading': 'System status',
    'kuma.admin.loading': 'Loading status …',
    'kuma.admin.overall': 'Overall status: {state}',
    'kuma.admin.monitors': 'Monitors',
    'kuma.admin.status.up': 'Available',
    'kuma.admin.status.down': 'Outage',
    'kuma.admin.status.maintenance': 'Maintenance',
    'kuma.admin.status.unknown': 'Unknown',
    'kuma.admin.uptime': '{percent} % / 24 h',
    'kuma.admin.incident': 'Current incident',
    'kuma.admin.updatedAt': 'Data as of: {time}',
    'kuma.admin.noData': 'No data yet',
    'kuma.admin.stale':
      'Data outdated: the last poll of the status page failed.',
    'kuma.admin.connection.connecting': 'Connection: connecting …',
    'kuma.admin.connection.live': 'Connection: live',
    'kuma.admin.connection.offline':
      'No live connection. Updating by polling every {seconds} seconds.',
    'kuma.admin.error':
      'The status could not be fetched. The last known state is shown.',
    'kuma.admin.errorEmpty': 'The status could not be fetched.',
    'kuma.admin.notConfigured': 'Status source not configured',
    'kuma.admin.notConfiguredText':
      'No Kuma status page is set up for this instance.',
    'kuma.admin.announce': '{name}: {state}',
  },
});
