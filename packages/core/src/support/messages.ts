import {
  createTranslator,
  defineMessages,
  type Catalogs,
  type Translate,
} from '@kieksme/csp-sdk';

/**
 * Support runtime strings: chat errors, conversation system messages and the
 * texts of the Teams, Slack and Telegram support bots.
 * ChatError carries one of these keys as its message; the display layer
 * (e.g. the bots) translates it with `t(error.message)`.
 */
export const supportMessages = defineMessages({
  'de-Sie': {
    'support.actionDone': 'Support-Aktion verarbeitet.',
    'support.replyNotForwarded':
      'Support-Antwort nicht weitergeleitet: {reason}',
    'support.demoReply':
      'Hallo, ich bin Lena vom Support. Wie kann ich Ihnen helfen?',
    'support.error.badRequest': 'Ungültige Anfrage',
    'support.error.tryLater': 'Bitte versuchen Sie es später erneut.',
    'support.error.sessionExpired':
      'Chat-Sitzung abgelaufen. Bitte verbinden Sie den Chat neu.',
    'support.error.signInAgain':
      'Bitte melden Sie sich erneut mit Ihrem Microsoft-Konto an.',
    'support.error.closed': 'Gespräch bereits abgeschlossen',
    'support.error.assigneeOnly':
      'Nur die zuständige Supportperson darf diese Aktion ausführen.',
    'support.error.alreadyTaken': 'Das Gespräch wurde bereits übernommen.',
    'support.error.replyLength': 'Antwort muss 1 bis 4000 Zeichen enthalten.',
    'support.error.limitReached':
      'Gesprächslimit erreicht. Bitte abschließen und einen neuen Chat starten.',
    'support.error.limitShort': 'Gesprächslimit erreicht. Bitte abschließen.',
    'support.error.notFound': 'Gespräch nicht gefunden',
    'support.error.closeFirst':
      'Bitte schließen Sie zuerst ein laufendes Gespräch ab.',
    'support.error.waitMinute': 'Bitte warten Sie eine Minute.',
    'support.error.closedStartNew':
      'Gespräch abgeschlossen. Bitte starten Sie einen neuen Chat.',
    'support.error.waitForAnswer': 'Bitte warten Sie auf die aktuelle Antwort.',
    'support.error.startNew': 'Bitte starten Sie ein neues Gespräch.',
    'support.error.retryShortly': 'Bitte versuchen Sie es gleich erneut.',
    'support.error.tooManyStreams': 'Zu viele offene Chat-Verbindungen.',
    'support.error.wrongContext': 'Falscher Slack-Kontext',
    'support.error.invalidSlackRequest': 'Ungültige Slack-Anfrage',
    'support.error.invalidSlackAction': 'Ungültige Slack-Aktion',
    'support.error.invalidSlackSignature': 'Ungültige Slack-Signatur',
    'support.error.retrySlack': 'Slack-Anfrage bitte wiederholen',
    'support.error.invalidTelegramSecret': 'Ungültiges Telegram-Webhook-Secret',
    'support.error.invalidTelegramUpdate': 'Ungültiges Telegram-Update',
    'support.noPermission': 'Keine bestätigte Supportberechtigung.',
    'support.visitor': 'Besucher {id}',
    'support.visitorLabel': 'Besucher · {name}',
    'support.userDefault': 'Portal-Nutzer',
    'support.demoUser': 'Portal-Nutzer Demo',
    'support.supportName': 'Support',
    'support.supportLabel': 'Support · {name}',
    'support.conversation': 'Gespräch',
    'support.msg.requested':
      'Sie haben persönlichen Support angefragt. Der digitale Assistent pausiert. Sie können weitere Informationen schreiben.',
    'support.msg.resolvedVisitor':
      'Der Besucher hat das Problem als gelöst markiert.',
    'support.msg.resolvedSupport':
      '{name} vom Support hat das Problem als gelöst markiert.',
    'support.msg.taken':
      '{name} hat übernommen. Sie chatten jetzt mit einem echten Menschen.',
    'support.msg.released':
      '{name} hat das Gespräch an den digitalen Assistenten zurückgegeben.',
    'support.msg.closed': '{name} hat das Gespräch abgeschlossen.',
    'support.notice.taken': 'Persönlicher Support übernommen · {name}.',
    'support.notice.resolved': 'Problem gelöst.',
    'support.notice.closed': 'Gespräch abgeschlossen.',
    'support.notice.released':
      'Das Gespräch wurde an den digitalen Assistenten zurückgegeben.',
    'support.notice.requested':
      'Persönlicher Support angefragt. Bitte übernehmen.',
    'support.action.take': 'Übernehmen',
    'support.action.resolve': 'Problem gelöst',
    'support.action.release': 'An Bot zurückgeben',
    'support.action.releaseBot': 'Bot freigeben',
    'support.action.close': 'Abschließen',
    'support.status.waiting': 'Persönlicher Support angefragt · KI pausiert',
    'support.status.bot': 'Digitaler Assistent',
    'support.status.resolved': 'Problem gelöst',
    'support.status.closed': 'Abgeschlossen',
    'support.status.support': 'Support: {name}',
    'support.card.title': 'Portal-Support',
    'support.card.titleUser': 'Portal-Support · {name}',
    'support.card.user': 'Portal-Nutzer: {name}',
    'support.card.conversation': 'Gespräch: {id}',
    'support.card.status': 'Status: {status}',
    'support.card.slackUpdate': 'Portal-Support: {name}',
    'support.card.assigned':
      '{name} betreut dieses Gespräch. Ihre Antworten gehen jetzt direkt an den Nutzer. Nachrichten anderer Personen bleiben intern.',
    'support.card.waiting':
      'Persönlicher Support angefragt. KI pausiert. Bitte übernehmen.',
    'support.card.botActive':
      'Digitaler Assistent aktiv. Erst übernehmen, dann Kundenantworten schreiben.',
    'support.card.mentionName': 'Support {n}',
  },
  'de-Du': {
    'support.actionDone': 'Support-Aktion verarbeitet.',
    'support.replyNotForwarded':
      'Support-Antwort nicht weitergeleitet: {reason}',
    'support.demoReply':
      'Hallo, ich bin Lena vom Support. Wie kann ich dir helfen?',
    'support.error.badRequest': 'Ungültige Anfrage',
    'support.error.tryLater': 'Bitte versuche es später erneut.',
    'support.error.sessionExpired':
      'Chat-Sitzung abgelaufen. Bitte verbinde den Chat neu.',
    'support.error.signInAgain':
      'Bitte melde dich erneut mit deinem Microsoft-Konto an.',
    'support.error.closed': 'Gespräch bereits abgeschlossen',
    'support.error.assigneeOnly':
      'Nur die zuständige Supportperson darf diese Aktion ausführen.',
    'support.error.alreadyTaken': 'Das Gespräch wurde bereits übernommen.',
    'support.error.replyLength': 'Antwort muss 1 bis 4000 Zeichen enthalten.',
    'support.error.limitReached':
      'Gesprächslimit erreicht. Bitte abschließen und einen neuen Chat starten.',
    'support.error.limitShort': 'Gesprächslimit erreicht. Bitte abschließen.',
    'support.error.notFound': 'Gespräch nicht gefunden',
    'support.error.closeFirst':
      'Bitte schließe zuerst ein laufendes Gespräch ab.',
    'support.error.waitMinute': 'Bitte warte eine Minute.',
    'support.error.closedStartNew':
      'Gespräch abgeschlossen. Bitte starte einen neuen Chat.',
    'support.error.waitForAnswer': 'Bitte warte auf die aktuelle Antwort.',
    'support.error.startNew': 'Bitte starte ein neues Gespräch.',
    'support.error.retryShortly': 'Bitte versuche es gleich erneut.',
    'support.error.tooManyStreams': 'Zu viele offene Chat-Verbindungen.',
    'support.error.wrongContext': 'Falscher Slack-Kontext',
    'support.error.invalidSlackRequest': 'Ungültige Slack-Anfrage',
    'support.error.invalidSlackAction': 'Ungültige Slack-Aktion',
    'support.error.invalidSlackSignature': 'Ungültige Slack-Signatur',
    'support.error.retrySlack': 'Slack-Anfrage bitte wiederholen',
    'support.error.invalidTelegramSecret': 'Ungültiges Telegram-Webhook-Secret',
    'support.error.invalidTelegramUpdate': 'Ungültiges Telegram-Update',
    'support.noPermission': 'Keine bestätigte Supportberechtigung.',
    'support.visitor': 'Besucher {id}',
    'support.visitorLabel': 'Besucher · {name}',
    'support.userDefault': 'Portal-Nutzer',
    'support.demoUser': 'Portal-Nutzer Demo',
    'support.supportName': 'Support',
    'support.supportLabel': 'Support · {name}',
    'support.conversation': 'Gespräch',
    'support.msg.requested':
      'Du hast persönlichen Support angefragt. Der digitale Assistent pausiert. Du kannst weitere Informationen schreiben.',
    'support.msg.resolvedVisitor':
      'Der Besucher hat das Problem als gelöst markiert.',
    'support.msg.resolvedSupport':
      '{name} vom Support hat das Problem als gelöst markiert.',
    'support.msg.taken':
      '{name} hat übernommen. Du chattest jetzt mit einem echten Menschen.',
    'support.msg.released':
      '{name} hat das Gespräch an den digitalen Assistenten zurückgegeben.',
    'support.msg.closed': '{name} hat das Gespräch abgeschlossen.',
    'support.notice.taken': 'Persönlicher Support übernommen · {name}.',
    'support.notice.resolved': 'Problem gelöst.',
    'support.notice.closed': 'Gespräch abgeschlossen.',
    'support.notice.released':
      'Das Gespräch wurde an den digitalen Assistenten zurückgegeben.',
    'support.notice.requested':
      'Persönlicher Support angefragt. Bitte übernehmen.',
    'support.action.take': 'Übernehmen',
    'support.action.resolve': 'Problem gelöst',
    'support.action.release': 'An Bot zurückgeben',
    'support.action.releaseBot': 'Bot freigeben',
    'support.action.close': 'Abschließen',
    'support.status.waiting': 'Persönlicher Support angefragt · KI pausiert',
    'support.status.bot': 'Digitaler Assistent',
    'support.status.resolved': 'Problem gelöst',
    'support.status.closed': 'Abgeschlossen',
    'support.status.support': 'Support: {name}',
    'support.card.title': 'Portal-Support',
    'support.card.titleUser': 'Portal-Support · {name}',
    'support.card.user': 'Portal-Nutzer: {name}',
    'support.card.conversation': 'Gespräch: {id}',
    'support.card.status': 'Status: {status}',
    'support.card.slackUpdate': 'Portal-Support: {name}',
    'support.card.assigned':
      '{name} betreut dieses Gespräch. Deine Antworten gehen jetzt direkt an den Nutzer. Nachrichten anderer Personen bleiben intern.',
    'support.card.waiting':
      'Persönlicher Support angefragt. KI pausiert. Bitte übernehmen.',
    'support.card.botActive':
      'Digitaler Assistent aktiv. Erst übernehmen, dann Kundenantworten schreiben.',
    'support.card.mentionName': 'Support {n}',
  },
  en: {
    'support.actionDone': 'Support action processed.',
    'support.replyNotForwarded': 'Support reply not forwarded: {reason}',
    'support.demoReply': 'Hello, I am Lena from support. How can I help you?',
    'support.error.badRequest': 'Invalid request',
    'support.error.tryLater': 'Please try again later.',
    'support.error.sessionExpired':
      'Chat session expired. Please reconnect the chat.',
    'support.error.signInAgain':
      'Please sign in again with your Microsoft account.',
    'support.error.closed': 'Conversation already closed',
    'support.error.assigneeOnly':
      'Only the assigned support person may perform this action.',
    'support.error.alreadyTaken':
      'The conversation has already been taken over.',
    'support.error.replyLength': 'The reply must contain 1 to 4000 characters.',
    'support.error.limitReached':
      'Conversation limit reached. Please close it and start a new chat.',
    'support.error.limitShort': 'Conversation limit reached. Please close it.',
    'support.error.notFound': 'Conversation not found',
    'support.error.closeFirst': 'Please close an open conversation first.',
    'support.error.waitMinute': 'Please wait a minute.',
    'support.error.closedStartNew':
      'Conversation closed. Please start a new chat.',
    'support.error.waitForAnswer': 'Please wait for the current answer.',
    'support.error.startNew': 'Please start a new conversation.',
    'support.error.retryShortly': 'Please try again in a moment.',
    'support.error.tooManyStreams': 'Too many open chat connections.',
    'support.error.wrongContext': 'Wrong Slack context',
    'support.error.invalidSlackRequest': 'Invalid Slack request',
    'support.error.invalidSlackAction': 'Invalid Slack action',
    'support.error.invalidSlackSignature': 'Invalid Slack signature',
    'support.error.retrySlack': 'Please repeat the Slack request',
    'support.error.invalidTelegramSecret': 'Invalid Telegram webhook secret',
    'support.error.invalidTelegramUpdate': 'Invalid Telegram update',
    'support.noPermission': 'No confirmed support permission.',
    'support.visitor': 'Visitor {id}',
    'support.visitorLabel': 'Visitor · {name}',
    'support.userDefault': 'Portal user',
    'support.demoUser': 'Portal user demo',
    'support.supportName': 'Support',
    'support.supportLabel': 'Support · {name}',
    'support.conversation': 'Conversation',
    'support.msg.requested':
      'You requested personal support. The digital assistant is paused. You can add more information.',
    'support.msg.resolvedVisitor': 'The visitor marked the problem as solved.',
    'support.msg.resolvedSupport':
      '{name} from support marked the problem as solved.',
    'support.msg.taken':
      '{name} has taken over. You are now chatting with a real person.',
    'support.msg.released':
      '{name} handed the conversation back to the digital assistant.',
    'support.msg.closed': '{name} closed the conversation.',
    'support.notice.taken': 'Personal support taken over · {name}.',
    'support.notice.resolved': 'Problem solved.',
    'support.notice.closed': 'Conversation closed.',
    'support.notice.released':
      'The conversation was handed back to the digital assistant.',
    'support.notice.requested': 'Personal support requested. Please take over.',
    'support.action.take': 'Take over',
    'support.action.resolve': 'Problem solved',
    'support.action.release': 'Hand back to bot',
    'support.action.releaseBot': 'Release bot',
    'support.action.close': 'Close',
    'support.status.waiting': 'Personal support requested · AI paused',
    'support.status.bot': 'Digital assistant',
    'support.status.resolved': 'Problem solved',
    'support.status.closed': 'Closed',
    'support.status.support': 'Support: {name}',
    'support.card.title': 'Portal support',
    'support.card.titleUser': 'Portal support · {name}',
    'support.card.user': 'Portal user: {name}',
    'support.card.conversation': 'Conversation: {id}',
    'support.card.status': 'Status: {status}',
    'support.card.slackUpdate': 'Portal support: {name}',
    'support.card.assigned':
      '{name} is handling this conversation. Your replies now go directly to the user. Messages from other people stay internal.',
    'support.card.waiting':
      'Personal support requested. AI paused. Please take over.',
    'support.card.botActive':
      'Digital assistant active. Take over first, then write customer replies.',
    'support.card.mentionName': 'Support {n}',
  },
});

/** Merges catalogs of several modules per locale (later wins). */
export function mergeCatalogs(...catalogs: Catalogs[]): Catalogs {
  const locales = ['de-Sie', 'de-Du', 'en'] as const;
  return Object.fromEntries(
    locales.map((l) => [l, Object.assign({}, ...catalogs.map((c) => c[l]))]),
  ) as Catalogs;
}

/** Default translator (de-Sie) for callers that do not pass one. */
export const defaultSupportT: Translate = createTranslator('de-Sie', [
  supportMessages,
]).t;
