import {
  App,
  toThreadedConversationId,
  type IHttpServerAdapter,
} from '@microsoft/teams.apps';
import type { ServerContext, Translate } from '@kieksme/csp-sdk';
import { z } from 'zod';
import {
  ChatError,
  action,
  supportReply,
  requestNotice,
  visitorLabel,
  type Conversation,
  type Delivery,
} from './conversations.js';
import { defaultSupportT } from '@kieksme/csp-core/support';
import { supportAuthorizer } from './auth.js';
import type { TeamsConfig } from './config.js';
import type { Store } from './store.js';
export function card(c: Conversation, t: Translate = defaultSupportT) {
  return {
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      {
        type: 'TextBlock',
        text: t('support.card.titleUser', { name: c.owner.name }),
        weight: 'Bolder',
        wrap: true,
      },
      {
        type: 'TextBlock',
        text: `${c.owner.email ?? ''}\n${t('support.card.conversation', { id: c.id })}`,
        wrap: true,
      },
      {
        type: 'TextBlock',
        text:
          c.status === 'support'
            ? t('support.card.assigned', { name: c.support?.name ?? '' })
            : c.status === 'closed'
              ? c.resolution
                ? t('support.notice.resolved')
                : t('support.notice.closed')
              : c.status === 'waiting'
                ? t('support.card.waiting')
                : t('support.card.botActive'),
        wrap: true,
      },
    ],
    actions:
      c.status === 'closed'
        ? []
        : (c.status === 'bot' || c.status === 'waiting'
            ? [
                ['take', t('support.action.take')],
                ['resolve', t('support.action.resolve')],
              ]
            : [
                ['release', t('support.action.releaseBot')],
                ['close', t('support.action.close')],
                ['resolve', t('support.action.resolve')],
              ]
          ).map(([action, title]) => ({
            type: 'Action.Submit',
            title,
            data: { action, conversationId: c.id },
          })),
  };
}
const actionSchema = z.object({
  action: z.enum(['take', 'release', 'close', 'resolve']),
  conversationId: z.string().uuid(),
});
export async function createTeamsBridge(
  app: ServerContext['app'],
  store: Store,
  config: TeamsConfig,
  fetcher: typeof fetch,
  onTake: (id: string) => void = () => {},
  t: Translate = defaultSupportT,
) {
  const mentionName = (i: number) =>
    t('support.card.mentionName', { n: i + 1 });
  const adapter: IHttpServerAdapter = {
    async stop() {},
    registerRoute(method, path, handler) {
      // SDK authenticates the service JWT before dispatching. Never supply a request.token override.
      app.route({
        method,
        url: path,
        handler: async (req, reply) => {
          const headers = Object.fromEntries(
            Object.entries(req.headers).filter(
              (entry): entry is [string, string | string[]] =>
                entry[1] !== undefined,
            ),
          );
          const response = await handler({ body: req.body, headers });
          return reply.code(response.status).send(response.body);
        },
      });
    },
  };
  const teams = new App({
    clientId: config.CSP_TEAMS_APP_ID,
    clientSecret: config.CSP_TEAMS_APP_SECRET,
    tenantId: config.CSP_ENTRA_TENANT_ID,
    serviceUrl: config.CSP_TEAMS_SERVICE_URL,
    httpServerAdapter: adapter,
    telemetry: { agent365: false },
  });
  const authorize = supportAuthorizer(
    config.CSP_ENTRA_TENANT_ID!,
    config.CSP_TEAMS_APP_ID!,
    config.CSP_TEAMS_APP_SECRET!,
    config.CSP_TEAMS_SUPPORT_GROUP_ID!,
    fetcher,
    config.CSP_TEAMS_SUPPORT_AUTH === 'team'
      ? config.CSP_TEAMS_TEAM_ID
      : undefined,
  );
  teams.on('message', async ({ activity, reply }) => {
    const data = activity.channelData;
    if (
      data?.tenant?.id !== config.CSP_ENTRA_TENANT_ID ||
      data?.team?.id !== config.CSP_TEAMS_TEAM_ID ||
      data?.channel?.id !== config.CSP_TEAMS_CHANNEL_ID ||
      !activity.from.aadObjectId ||
      activity.from.id === `28:${config.CSP_TEAMS_APP_ID}`
    )
      return;
    const base = activity.conversation.id.split(';messageid=')[0];
    const root =
      activity.replyToId ?? activity.conversation.id.split(';messageid=')[1];
    const parsed = actionSchema.safeParse(activity.value);
    const c = parsed.success
      ? await store.get(parsed.data.conversationId)
      : root
        ? await store.findThread(base, root)
        : undefined;
    // A card payload is not authority: it must originate in the mapped conversation.
    if (
      !c?.thread ||
      c.thread.conversationId !== base ||
      !root ||
      (c.thread.rootId !== root && c.supportRequest?.messageId !== root)
    )
      return;
    if (
      !parsed.success &&
      (c.status !== 'support' || c.support?.id !== activity.from.aadObjectId)
    )
      return;
    if (!(await authorize(activity.from.aadObjectId))) {
      if (parsed.success) await reply(t('support.noPermission'));
      return;
    }
    const person = {
      id: activity.from.aadObjectId,
      name: activity.from.name ?? t('support.supportName'),
    };
    try {
      const taken = await store.change(c.id, (current, queue) => {
        const eventId = activity.id;
        if (current.seen.includes(eventId)) return false;
        if (parsed.success) {
          action(current, parsed.data.action, person, queue, t);
          current.seen.push(eventId);
          return (
            parsed.data.action === 'take' || parsed.data.action === 'resolve'
          );
        } else {
          // Ignore attachments and edits (message.update has a separate SDK route).
          if (activity.attachments?.length) return;
          const text = (activity.text ?? '')
            .replace(/<at>[^<]*<\/at>/g, '')
            .replace(/<br\s*\/?\s*>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');
          supportReply(current, person, eventId, text, queue);
        }
      });
      if (taken) onTake(c.id);
    } catch (e) {
      if (e instanceof ChatError) await reply(t(e.message, e.params));
      else throw e;
    }
  });
  await teams.initialize();
  return {
    async send(job: Delivery, c: Conversation) {
      if (job.kind === 'create') {
        if (c.thread) return;
        const result = await teams.api.conversations.create({
          tenantId: config.CSP_ENTRA_TENANT_ID,
          channelData: {
            channel: { id: config.CSP_TEAMS_CHANNEL_ID },
            team: { id: config.CSP_TEAMS_TEAM_ID },
            tenant: { id: config.CSP_ENTRA_TENANT_ID },
          },
          activity: {
            type: 'message',
            attachments: [
              {
                contentType: 'application/vnd.microsoft.card.adaptive',
                content: card(c, t),
              },
            ],
          },
        });
        if (!result.id || !result.activityId)
          throw new Error('Teams did not return thread identifiers');
        await store.change(c.id, (current) => {
          current.thread = {
            conversationId: result.id.split(';messageid=')[0],
            rootId: result.activityId!,
            serviceUrl: result.serviceUrl || config.CSP_TEAMS_SERVICE_URL,
          };
        });
      } else {
        if (!c.thread) throw new Error('Thread not created yet');
        const url = new URL(
          c.thread.serviceUrl ?? config.CSP_TEAMS_SERVICE_URL,
        );
        if (
          url.protocol !== 'https:' ||
          url.hostname !== new URL(config.CSP_TEAMS_SERVICE_URL).hostname ||
          url.username ||
          url.password ||
          url.port
        )
          throw new Error('Unexpected Teams service URL');
        const api = teams.api.fromServiceUrl({ serviceUrl: url.href });
        if (job.kind === 'request') {
          if (
            c.status !== 'waiting' ||
            c.supportRequest?.id !== job.id ||
            c.supportRequest.messageId
          )
            return;
          const targets: string[] = [];
          for (const id of job.targets ?? [])
            if (await authorize(id)) targets.push(id);
          const result = await api.conversations
            .activities(
              toThreadedConversationId(
                c.thread.conversationId,
                c.thread.rootId,
              ),
            )
            .create({
              type: 'message',
              text:
                targets.map((_, i) => `<at>${mentionName(i)}</at>`).join(' ') +
                ' ' +
                t('support.notice.requested'),
              entities: targets.map((id, i) => ({
                type: 'mention',
                mentioned: { id, role: 'user', name: mentionName(i) },
                text: `<at>${mentionName(i)}</at>`,
              })),
              attachments: [
                {
                  contentType: 'application/vnd.microsoft.card.adaptive',
                  content: card(c, t),
                },
              ],
            });
          if (!result.id)
            throw new Error('Missing Teams notification identifier');
          await store.change(c.id, (current) => {
            if (current.supportRequest?.id === job.id)
              current.supportRequest.messageId = result.id;
          });
        } else if (job.kind === 'card') {
          await api.conversations
            .activities(c.thread.conversationId)
            .update(c.thread.rootId, {
              type: 'message',
              attachments: [
                {
                  contentType: 'application/vnd.microsoft.card.adaptive',
                  content: card(c, t),
                },
              ],
            });
          if (c.supportRequest?.messageId && c.status !== 'waiting')
            await api.conversations
              .activities(c.thread.conversationId)
              .update(c.supportRequest.messageId, {
                type: 'message',
                textFormat: 'plain',
                text: requestNotice(c, t),
                attachments: [
                  {
                    contentType: 'application/vnd.microsoft.card.adaptive',
                    content: { ...card(c, t), actions: [] },
                  },
                ],
              });
        } else if (job.message) {
          await api.conversations
            .activities(
              toThreadedConversationId(
                c.thread.conversationId,
                c.thread.rootId,
              ),
            )
            .create(channelMessage(c, job.message, t));
        }
      }
    },
    async close() {
      await teams.stop();
    },
  };
}

export function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\"', '&quot;');
}

export function channelMessage(
  c: Conversation,
  message: NonNullable<Delivery['message']>,
  t: Translate = defaultSupportT,
) {
  const label =
    message.kind === 'user'
      ? visitorLabel(c.owner.name, t)
      : message.kind === 'bot'
        ? '🤖'
        : message.kind === 'support'
          ? t('support.supportLabel', {
              name: message.name ?? t('support.supportName'),
            })
          : t('support.conversation');
  return {
    type: 'message' as const,
    textFormat: message.kind === 'user' ? ('xml' as const) : ('plain' as const),
    text:
      message.kind === 'user'
        ? `<b>${escapeHtml(label)}</b><br/><i>${escapeHtml(message.content).replaceAll('\n', '<br/>')}</i>`
        : `${label}${message.kind === 'bot' ? '' : ':'}\n${message.content}`,
  };
}
