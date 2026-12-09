import { defineMessages } from '@kieksme/csp-sdk';

/**
 * Default help content, resolved by `id` from the instance `content.json`.
 * Placeholders: `{brand}` (instance name) and `{hotline}` (contact label).
 */
export const contentMessages = defineMessages({
  'de-Sie': {
    'content.section.help.label': 'Hilfe',
    'content.section.help.title': 'Ein klarer nächster Schritt.',
    'content.section.faq.label': 'FAQ',
    'content.section.faq.title': 'Gut zu wissen.',
    'content.help.processesHeading': 'Der richtige Weg zur Lösung.',
    'content.help.ticketsHeading': 'Ein Anliegen? Hier geht’s los.',
    'content.help.openProcess': 'Prozess öffnen ↗',
    'content.help.showTemplate': 'Ticketvorlage anzeigen',
    'content.faq.search': 'FAQ durchsuchen',
    'content.faq.placeholder': 'Was möchten Sie wissen?',
    'content.faq.all': 'Alle',
    'content.faq.empty':
      'Keine passende Antwort. Unser Team hilft Ihnen weiter.',
    'content.process.incident.title': '1. Störung melden',
    'content.process.incident.text':
      'Beschreiben Sie **Auswirkung, Zeitpunkt und betroffenen Dienst**. Bei einem Ausfall rufen Sie bitte zuerst die Hotline an.',
    'content.process.followup.title': '2. Gemeinsam dranbleiben',
    'content.process.followup.text':
      'Unser Team analysiert die Ursache und informiert Sie über den nächsten Schritt. Aktuelle Meldungen finden Sie hier im Portal.',
    'content.ticket.support.title': '{brand} Support-Anfrage',
    'content.ticket.support.description':
      'Ein Problem melden oder Unterstützung anfragen.',
    'content.ticket.support.template':
      'Betroffener Dienst:\nSeit wann besteht das Problem?\nAuswirkung:\nKontakt für Rückfragen:',
    'content.ticket.service.title': '{brand} Service-Anfrage',
    'content.ticket.service.description':
      'Zugänge, Änderungen und neue Anforderungen.',
    'content.faq.urgent.category': 'Notfall',
    'content.faq.urgent.question':
      'Was mache ich bei einer dringenden Störung?',
    'content.faq.urgent.answer':
      'Rufen Sie die {hotline} an. Halten Sie den betroffenen Dienst, den Zeitpunkt und die Auswirkungen bereit.',
    'content.faq.ticket.category': 'Tickets',
    'content.faq.ticket.question':
      'Welche Informationen gehören in ein Ticket?',
    'content.faq.ticket.answer':
      'Nennen Sie den betroffenen Dienst, die Fehlermeldung, den Zeitpunkt und die Auswirkungen. Ein Screenshot kann helfen.',
    'content.faq.status.category': 'Status',
    'content.faq.status.question':
      'Wie erfahre ich, ob eine Störung bereits bekannt ist?',
    'content.faq.status.answer':
      'Prüfen Sie den Systemstatus und die aktuellen Meldungen im Portal. Bei Unklarheiten hilft Ihnen das {brand} Service-Team.',
  },
  'de-Du': {
    'content.section.help.label': 'Hilfe',
    'content.section.help.title': 'Ein klarer nächster Schritt.',
    'content.section.faq.label': 'FAQ',
    'content.section.faq.title': 'Gut zu wissen.',
    'content.help.processesHeading': 'Der richtige Weg zur Lösung.',
    'content.help.ticketsHeading': 'Ein Anliegen? Hier geht’s los.',
    'content.help.openProcess': 'Prozess öffnen ↗',
    'content.help.showTemplate': 'Ticketvorlage anzeigen',
    'content.faq.search': 'FAQ durchsuchen',
    'content.faq.placeholder': 'Was möchtest du wissen?',
    'content.faq.all': 'Alle',
    'content.faq.empty': 'Keine passende Antwort. Unser Team hilft dir weiter.',
    'content.process.incident.title': '1. Störung melden',
    'content.process.incident.text':
      'Beschreibe **Auswirkung, Zeitpunkt und betroffenen Dienst**. Bei einem Ausfall ruf bitte zuerst die Hotline an.',
    'content.process.followup.title': '2. Gemeinsam dranbleiben',
    'content.process.followup.text':
      'Unser Team analysiert die Ursache und informiert dich über den nächsten Schritt. Aktuelle Meldungen findest du hier im Portal.',
    'content.ticket.support.title': '{brand} Support-Anfrage',
    'content.ticket.support.description':
      'Ein Problem melden oder Unterstützung anfragen.',
    'content.ticket.support.template':
      'Betroffener Dienst:\nSeit wann besteht das Problem?\nAuswirkung:\nKontakt für Rückfragen:',
    'content.ticket.service.title': '{brand} Service-Anfrage',
    'content.ticket.service.description':
      'Zugänge, Änderungen und neue Anforderungen.',
    'content.faq.urgent.category': 'Notfall',
    'content.faq.urgent.question':
      'Was mache ich bei einer dringenden Störung?',
    'content.faq.urgent.answer':
      'Ruf die {hotline} an. Halte den betroffenen Dienst, den Zeitpunkt und die Auswirkungen bereit.',
    'content.faq.ticket.category': 'Tickets',
    'content.faq.ticket.question':
      'Welche Informationen gehören in ein Ticket?',
    'content.faq.ticket.answer':
      'Nenne den betroffenen Dienst, die Fehlermeldung, den Zeitpunkt und die Auswirkungen. Ein Screenshot kann helfen.',
    'content.faq.status.category': 'Status',
    'content.faq.status.question':
      'Wie erfahre ich, ob eine Störung bereits bekannt ist?',
    'content.faq.status.answer':
      'Prüfe den Systemstatus und die aktuellen Meldungen im Portal. Bei Unklarheiten hilft dir das {brand} Service-Team.',
  },
  en: {
    'content.section.help.label': 'Help',
    'content.section.help.title': 'A clear next step.',
    'content.section.faq.label': 'FAQ',
    'content.section.faq.title': 'Good to know.',
    'content.help.processesHeading': 'The right path to a solution.',
    'content.help.ticketsHeading': 'Got a request? Start here.',
    'content.help.openProcess': 'Open process ↗',
    'content.help.showTemplate': 'Show ticket template',
    'content.faq.search': 'Search FAQ',
    'content.faq.placeholder': 'What would you like to know?',
    'content.faq.all': 'All',
    'content.faq.empty': 'No matching answer. Our team will help you.',
    'content.process.incident.title': '1. Report an incident',
    'content.process.incident.text':
      'Describe the **impact, time and affected service**. In case of an outage, please call the hotline first.',
    'content.process.followup.title': '2. Staying on it together',
    'content.process.followup.text':
      'Our team analyses the cause and informs you about the next step. You will find current notices here in the portal.',
    'content.ticket.support.title': '{brand} support request',
    'content.ticket.support.description':
      'Report a problem or ask for assistance.',
    'content.ticket.support.template':
      'Affected service:\nSince when has the problem existed?\nImpact:\nContact for follow-up questions:',
    'content.ticket.service.title': '{brand} service request',
    'content.ticket.service.description':
      'Access, changes and new requirements.',
    'content.faq.urgent.category': 'Emergency',
    'content.faq.urgent.question':
      'What do I do in case of an urgent incident?',
    'content.faq.urgent.answer':
      'Call the {hotline}. Have the affected service, the time and the impact ready.',
    'content.faq.ticket.category': 'Tickets',
    'content.faq.ticket.question': 'What information belongs in a ticket?',
    'content.faq.ticket.answer':
      'State the affected service, the error message, the time and the impact. A screenshot can help.',
    'content.faq.status.category': 'Status',
    'content.faq.status.question':
      'How do I find out whether an incident is already known?',
    'content.faq.status.answer':
      'Check the system status and the current notices in the portal. If anything is unclear, the {brand} service team will help you.',
  },
});
