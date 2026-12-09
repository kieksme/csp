import { randomUUID } from 'node:crypto';
import type { Translate } from '@kieksme/csp-sdk';
import { defaultSupportT } from './messages.js';
import type { ChatResponder, Source } from '@kieksme/csp-sdk';
export interface Identity {
  tenantId: string;
  userId: string;
  name: string;
  email?: string;
}
export interface SupportPerson {
  id: string;
  name: string;
}
export interface Message {
  id: string;
  kind: 'user' | 'bot' | 'support' | 'system';
  content: string;
  name?: string;
  complete: boolean;
  responder?: ChatResponder;
  sources?: Omit<Source, 'text'>[];
}
export interface Event {
  seq: number;
  type: 'message' | 'status';
  data:
    | Message
    | {
        status: Conversation['status'];
        support?: SupportPerson;
        resolution?: Conversation['resolution'];
        supportRequest?: Conversation['supportRequest'];
      };
}
export interface Conversation {
  id: string;
  owner: Identity;
  status: 'bot' | 'waiting' | 'support' | 'closed';
  supportRequest?: {
    id: string;
    at: number;
    notification: 'pending' | 'sent' | 'failed';
    messageId?: string;
  };
  support?: SupportPerson;
  resolution?: { by: 'visitor' | 'support'; name: string; at: number };
  supportSince?: number;
  supportActionAt?: number;
  messages: Message[];
  events: Event[];
  updatedAt: number;
  generation?: string;
  thread?: {
    conversationId: string;
    rootId: string;
    serviceUrl?: string;
    lastUpdateAt?: number;
  };
  seen: string[];
}
export interface Delivery {
  id: string;
  conversationId: string;
  message?: Message;
  kind: 'create' | 'message' | 'card' | 'request';
  targets?: string[];
}
/** `message` is a `support.error.*` key; translate it where it is shown. */
export class ChatError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public params?: Record<string, string | number>,
  ) {
    super(message);
  }
}
export function conversation(owner: Identity): Conversation {
  return {
    id: randomUUID(),
    owner,
    status: 'bot',
    messages: [],
    events: [],
    updatedAt: Date.now(),
    seen: [],
  };
}
export function emit(
  c: Conversation,
  type: Event['type'],
  data: Event['data'],
) {
  c.events.push({
    seq: (c.events.at(-1)?.seq ?? 0) + 1,
    type,
    data: structuredClone(data),
  });
  if (c.events.length > 64) c.events.splice(0, c.events.length - 64);
  c.updatedAt = Date.now();
}
export function status(c: Conversation) {
  emit(c, 'status', {
    status: c.status,
    support: c.support,
    resolution: c.resolution,
    supportRequest: c.supportRequest,
  });
}
export function append(c: Conversation, message: Message) {
  c.messages.push(message);
  emit(c, 'message', message);
}
export function delivery(
  c: Conversation,
  kind: Delivery['kind'],
  message?: Message,
): Delivery {
  return {
    id: randomUUID(),
    conversationId: c.id,
    kind,
    message: message && structuredClone(message),
  };
}
export function interrupt(c: Conversation, queue: Delivery[]) {
  const message = c.messages.find((m) => m.id === c.generation);
  if (message && !message.complete) {
    message.complete = true;
    message.content += '\n(Antwort unterbrochen)';
    emit(c, 'message', message);
    queue.push(delivery(c, 'message', message));
  }
  delete c.generation;
}
export function requestSupport(
  c: Conversation,
  targets: string[],
  queue: Delivery[],
  t: Translate = defaultSupportT,
) {
  if (c.status === 'closed') throw new ChatError(409, 'support.error.closed');
  if (c.status !== 'bot') return;
  interrupt(c, queue);
  c.status = 'waiting';
  const job = delivery(c, 'request');
  job.targets = targets;
  c.supportRequest = { id: job.id, at: Date.now(), notification: 'pending' };
  status(c);
  append(c, {
    id: randomUUID(),
    kind: 'system',
    complete: true,
    content: t('support.msg.requested'),
  });
  queue.push(job, delivery(c, 'card'));
}
export function resolveConversation(
  c: Conversation,
  actor: { by: 'visitor' | 'support'; name: string },
  queue: Delivery[],
  t: Translate = defaultSupportT,
) {
  if (c.resolution) return;
  if (c.status === 'closed') throw new ChatError(409, 'support.error.closed');
  interrupt(c, queue);
  c.status = 'closed';
  delete c.support;
  c.resolution = { ...actor, at: Date.now() };
  status(c);
  const message: Message = {
    id: randomUUID(),
    kind: 'system',
    complete: true,
    content:
      actor.by === 'visitor'
        ? t('support.msg.resolvedVisitor')
        : t('support.msg.resolvedSupport', { name: actor.name }),
  };
  append(c, message);
  queue.push(delivery(c, 'message', message), delivery(c, 'card'));
}
export function action(
  c: Conversation,
  name: 'take' | 'release' | 'close' | 'resolve',
  person: SupportPerson,
  queue: Delivery[],
  t: Translate = defaultSupportT,
) {
  if (name === 'resolve') {
    if (c.status === 'support' && c.support?.id !== person.id)
      throw new ChatError(403, 'support.error.assigneeOnly');
    resolveConversation(c, { by: 'support', name: person.name }, queue, t);
    return;
  }
  if (c.status === 'closed') throw new ChatError(409, 'support.error.closed');
  if (name === 'take') {
    if (c.status === 'support') {
      if (c.support?.id === person.id) return;
      throw new ChatError(409, 'support.error.alreadyTaken');
    }
    interrupt(c, queue);
    c.status = 'support';
    c.support = person;
  } else {
    if (c.status !== 'support' || c.support?.id !== person.id)
      throw new ChatError(403, 'support.error.assigneeOnly');
    c.status = name === 'release' ? 'bot' : 'closed';
    delete c.support;
  }
  status(c);
  const message: Message = {
    id: randomUUID(),
    kind: 'system',
    complete: true,
    content:
      name === 'take'
        ? t('support.msg.taken', { name: person.name })
        : name === 'release'
          ? t('support.msg.released', { name: person.name })
          : t('support.msg.closed', { name: person.name }),
  };
  append(c, message);
  queue.push(delivery(c, 'message', message), delivery(c, 'card'));
}
export function supportReply(
  c: Conversation,
  person: SupportPerson,
  id: string,
  text: string,
  queue: Delivery[],
) {
  if (c.seen.includes(id)) return;
  if (c.status !== 'support' || c.support?.id !== person.id) return;
  if (!text.trim() || text.length > 4000)
    throw new ChatError(400, 'support.error.replyLength');
  if (
    c.messages.length >= 500 ||
    c.messages.reduce((n, m) => n + m.content.length, 0) + text.length > 200000
  )
    throw new ChatError(409, 'support.error.limitReached');
  c.seen.push(id);
  append(c, {
    id: randomUUID(),
    kind: 'support',
    name: person.name,
    content: text.trim(),
    complete: true,
  });
  // The original support message is already in the thread; do not echo it back.
}
export function owned(
  c: Conversation | undefined,
  owner: Identity,
): Conversation {
  if (
    !c ||
    c.owner.tenantId !== owner.tenantId ||
    c.owner.userId !== owner.userId
  )
    throw new ChatError(404, 'support.error.notFound');
  return c;
}

export function requestNotice(c: Conversation, t: Translate = defaultSupportT) {
  return c.status === 'support'
    ? t('support.notice.taken', {
        name: c.support?.name ?? t('support.supportName'),
      })
    : c.status === 'closed'
      ? c.resolution
        ? t('support.notice.resolved')
        : t('support.notice.closed')
      : c.status === 'bot'
        ? t('support.notice.released')
        : t('support.notice.requested');
}
export function visitorLabel(name: string, t: Translate = defaultSupportT) {
  return /^(Besucher|Visitor) [a-f0-9]{8}$/.test(name)
    ? name
    : t('support.visitorLabel', { name });
}
