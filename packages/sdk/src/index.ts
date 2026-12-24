import semver from 'semver';
import { version } from '../package.json';
import { z } from 'zod';
import type { ComponentType } from 'react';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Catalogs, Locale, Translate } from './i18n.js';
import { sdkMessages } from './messages.js';
import { createTranslator, DEFAULT_LOCALE, intlLocale } from './i18n.js';
import { WEBMCP_NAME, webMcpPrefix, type WebMcpTool } from './webmcp.js';

export * from './webmcp.js';
export * from './mcp-servers.js';
export * from './mcp-sandbox.js';
export * from './i18n.js';
export * from './manifest.js';
export * from './local.js';
export { sdkMessages } from './messages.js';

export const SDK_VERSION = version;
export type Env = Record<string, string | undefined>;
export interface ChatResponder {
  name: string | null;
  role: 'on-duty' | 'service-team';
}
export interface Source {
  /** Optional provider-independent meaning for verified chat context. */
  kind?: 'schedule' | 'status';
  id: string;
  title: string;
  text: string;
  href?: string;
  updatedAt?: string;
  stale?: boolean;
}
export interface LiveData<T> {
  data: T | null;
  updatedAt: string | null;
  stale: boolean;
  error?: string;
}
export interface Person {
  id: string;
  name: string;
  email?: string;
  phones: string[];
  avatar?: string;
  role?: string;
}
export interface Shift {
  userId: string;
  name: string;
  start: string;
  end: string;
}
export interface Schedule {
  timezone: string;
  shifts: Shift[];
}
export interface Alert {
  id: string;
  title: string;
  description: string;
  status: string;
  createdAt: string;
  severity: number;
}
export type MonitorDayStatus = 'ok' | 'partial' | 'outage' | 'nodata';
export interface MonitorDay {
  /** UTC calendar day, `YYYY-MM-DD`. */
  date: string;
  status: MonitorDayStatus;
}
export type MonitorHourStatus = 'up' | 'down' | 'maintenance' | 'unknown';
export interface MonitorHour {
  /** Start of the UTC hour as ISO 8601, e.g. `2026-10-06T09:00:00.000Z`. */
  hour: string;
  status: MonitorHourStatus;
}
export interface Monitor {
  id: string;
  name: string;
  status: 'up' | 'down' | 'maintenance' | 'unknown';
  uptime?: number;
  /** Up to 90 UTC days, oldest first; the last entry is today. */
  days?: MonitorDay[];
  /** Up to 24 UTC hours, oldest first; the last entry is the current hour. */
  hours?: MonitorHour[];
}
export interface Status {
  monitors: Monitor[];
  incident?: string;
  url: string;
}
export const contentSchema = z.object({
  processes: z
    .array(
      z.object({
        id: z.string(),
        /** Omit to use the module's translated text for this `id`. */
        title: z.string().optional(),
        text: z.string().optional(),
        href: z.string().url().optional(),
      }),
    )
    .default([]),
  tickets: z
    .array(
      z.object({
        /** Selects the translated title, description and template. */
        id: z.string().optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        href: z.string().url(),
        template: z.string().optional(),
      }),
    )
    .default([]),
  faq: z
    .array(
      z.object({
        id: z.string(),
        category: z.string().optional(),
        question: z.string().optional(),
        answer: z.string().optional(),
      }),
    )
    .default([]),
});
export type Content = z.infer<typeof contentSchema>;
export interface ThemeTokens {
  accent?: string;
  accentSecondary?: string;
  hero?: string;
  paper?: string;
  card?: string;
  ink?: string;
  muted?: string;
  line?: string;
  soft?: string;
  success?: string;
  danger?: string;
  warning?: string;
  warningSurface?: string;
  warningInk?: string;
  neutral?: string;
  heroLine?: string;
  radius?: string;
  spacing?: string;
  contentWidth?: string;
  heroWidth?: string;
  fontSize?: string;
  fontMono?: string;
  fontFamily?: string;
}
export interface ChatSupportConfig {
  mode: 'teams' | 'slack' | 'telegram' | 'demo';
  auth?: 'msal' | 'session' | 'anonymous';
  tenantId?: string;
  clientId?: string;
  scope?: string;
  /** Same-origin path that ends the gateway session (`auth: "session"`). */
  logoutUrl?: string;
}
export interface ChatEvent {
  type: 'responder' | 'sources' | 'delta' | 'done';
  data: unknown;
}
/** A `POST /api/v1/chat` request started processing. */
export interface ChatRequestEvent {
  type: 'request';
  requestId: string;
  conversationId: string;
  /** Epoch ms. */
  at: number;
  /** Last user message. */
  message: string;
}
/** Exactly one per `request` event, whatever the outcome. */
export interface ChatFinishedEvent {
  type: 'finished';
  requestId: string;
  conversationId: string;
  /** Epoch ms. */
  startedAt: number;
  /** Epoch ms. */
  at: number;
  durationMs: number;
  /** `aborted`: the client disconnected; a timeout is `error`. */
  result: 'ok' | 'error' | 'aborted';
  provider: 'openai' | 'azure' | 'ollama' | 'demo';
  /** `null` if the failure happened before the responder was known. */
  responderRole: ChatResponder['role'] | null;
  sourceIds: string[];
  message: string;
  /** Only for `result: 'ok'`, capped at 16000 characters. */
  answer?: string;
}
export type ChatObserverEvent = ChatRequestEvent | ChatFinishedEvent;
export type ChatObserver = (event: ChatObserverEvent) => void | Promise<void>;
/** Input of `ChatEngine.complete`. */
export interface ChatCompletionInput {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  /** Overrides the model of the chat plugin (`CSP_CHAT_MODEL`). */
  model?: string;
  maxTokens: number;
  signal: AbortSignal;
}
export interface ChatEngine {
  stream(
    messages: { role: 'user' | 'assistant'; content: string }[],
    signal: AbortSignal,
  ): AsyncIterable<ChatEvent>;
  /**
   * Observes `POST /api/v1/chat`. Observers are not awaited, their errors are
   * swallowed, and events contain message content but no IP or identity.
   * Returns the unsubscribe function.
   */
  observe?(observer: ChatObserver): () => void;
  /**
   * One-shot completion without tools, with the provider of the chat plugin.
   * Resolves with the text only; rejects with a generic `Error` that carries no
   * key, URL or provider text. Not counted against the chat limits and not
   * observed. Missing when the chat plugin runs without a provider (demo).
   */
  complete?(input: ChatCompletionInput): Promise<string>;
}
export interface SwetrixConfig {
  projectId: string;
  apiUrl: string;
  enabled: boolean;
  variant: string;
  respectDNT: boolean;
}
export interface PublicConfig {
  /** Instance language and register; fixed per build. */
  locale: Locale;
  analytics?: { swetrix?: SwetrixConfig };
  chatSupport?: ChatSupportConfig;
  theme?: {
    mode: 'light' | 'dark' | 'system';
    tokens?: ThemeTokens;
    darkTokens?: ThemeTokens;
  };
  avatarNames?: Record<string, string>;
  customerVersion?: string;
  staticDemo?: boolean;
  name: string;
  tagline: string;
  description: string;
  color: string;
  background: string;
  logo?: string;
  icon?: string;
  domain?: string;
  basePath: string;
  apiUrl: string;
  phone: string;
  phoneLabel: string;
  demo: boolean;
  /** WebMCP tools for browser agents; enabled unless set to `false`. */
  webmcp?: boolean;
  pollMs: number;
  content: Content;
  avatarOverrides: Record<string, string>;
}
export interface BrowserContext {
  locale: Locale;
  /** Translates `namespace.key` using core and plugin catalogs. */
  t: Translate;
  surface?: 'hero';
  request?: typeof fetch;
  config: PublicConfig;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
}
export interface Section {
  placement?: 'hero';
  id: string;
  /** Message key (translated by the shell) or plain text. */
  title: string;
  /** Message key (translated by the shell) or plain text. */
  label: string;
  order: number;
  component: ComponentType<BrowserContext>;
}
export interface PluginMeta {
  id: string;
  sdkVersion: string;
  requires?: string[];
  /**
   * Load-order hint only: when one of these plugins is in the plugin list, it
   * is set up first. Missing ids are ignored. Must match between manifest and
   * exports, like `requires`.
   */
  optionalRequires?: string[];
}
export interface BrowserPlugin extends PluginMeta {
  /** Synthetic data only; used exclusively by the static demo transport. */
  demoData?: (path: string) => unknown | undefined;
  /** Synthetic knowledge for the browser-only demo chat. */
  demoSources?: () => Source[];
  /** Invisible browser integration, mounted once with the portal. */
  integration?: ComponentType<BrowserContext>;
  hero?: ComponentType<BrowserContext>;
  sections: Section[];
  /** Translations for this plugin; keys are `<plugin id>.<key>`. */
  messages?: Catalogs;
  /** Optional WebMCP tools; names must start with the plugin id. */
  tools?: WebMcpTool[];
}
/** Signed-in admin user as the browser shell passes it to modules; never carries a token. */
export interface AdminBrowserIdentity {
  name: string;
  provider: string;
  demo: boolean;
}
/** Thrown by `AdminApiClient` for an error status; `status` is the HTTP status. */
export class AdminApiError extends Error {
  readonly code = 'admin_api_error';
  constructor(readonly status: number) {
    super(`Admin API request failed with status ${status}`);
    this.name = 'AdminApiError';
  }
}
/** Checks `code` instead of `instanceof`, because packages can bundle their own SDK copy. */
export function isAdminApiError(err: unknown): err is AdminApiError {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'admin_api_error'
  );
}
/**
 * Calls `/admin/api/v1<path>` with the bearer token of the session. `path`
 * starts with `/` and stays below `/admin/api/v1/`. Throws `AdminApiError`
 * for an error status.
 */
export type AdminApiClient = <T>(
  path: string,
  init?: {
    method?: 'GET' | 'POST';
    /** Serialised as JSON. */
    body?: unknown;
    signal?: AbortSignal;
  },
) => Promise<T>;
/** Connection to `/admin/ws` as seen by one subscriber. */
export type AdminRealtimeState = 'connecting' | 'live' | 'offline';
export interface AdminRealtimeHandlers<T = unknown> {
  /** The full state: on every (re)subscription, with the snapshot of the topic. */
  onState(payload: T | undefined): void;
  /** A later event; its payload replaces the state. */
  onEvent(payload: T): void;
  onConnection(state: AdminRealtimeState): void;
}
export interface AdminBrowserContext {
  locale: Locale;
  /** Translates with `adminMessages` plus the `messages` of all admin modules. */
  t: Translate;
  identity: AdminBrowserIdentity;
  api: AdminApiClient;
  /**
   * Subscribes to a realtime topic over the shared `/admin/ws` connection of
   * the shell, which holds the token. The returned function ends the
   * subscription.
   */
  subscribe<T = unknown>(
    topic: string,
    handlers: AdminRealtimeHandlers<T>,
  ): () => void;
}
export interface AdminSection {
  /** Lowercase id (`^[a-z][a-z0-9-]*$`), route `/admin/<id>`; not `auth`, `assets`, `api`, `ws`. */
  id: string;
  /** Message key (translated by the shell) or plain text. */
  label: string;
  order: number;
  component: ComponentType<AdminBrowserContext>;
}
/** Browser part of an admin module, built into the admin SPA of one instance. */
export interface AdminBrowserPlugin extends PluginMeta {
  /** Id of the server `AdminModule`; without it the module counts as always configured. */
  module?: string;
  sections: AdminSection[];
  /** Translations for this module; keys are `<plugin id>.<key>`. */
  messages?: Catalogs;
}
/** Signed-in admin user, attached to the request by the admin plugin. */
/** Roles of the admin portal, lowest first; a higher role includes the lower ones. */
export const ADMIN_ROLES = ['viewer', 'configurator', 'operator'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
/** `true` if `role` is at least `minimum`. */
export const hasAdminRole = (role: AdminRole, minimum: AdminRole) =>
  ADMIN_ROLES.indexOf(role) >= ADMIN_ROLES.indexOf(minimum);
export interface AdminIdentity {
  id: string;
  name: string;
  provider: 'entra' | 'keycloak' | 'oidc' | 'demo';
  /** Highest role the identity's groups or roles map to; modules check roles, never group names. */
  role: AdminRole;
  /** Entra object id; only for provider `entra`. */
  oid?: string;
  /** Only `true` for the synthetic demo identity. */
  demo?: boolean;
}
/** Server part of an admin module; routes live below `/admin/api/v1/<id>`. */
export interface AdminModule {
  /** Lowercase id (`^[a-z][a-z0-9-]*$`), unique, not `me`. */
  id: string;
  /** Lowest role for requests other than `GET` and `HEAD`; default `operator`. Reading always needs `viewer`. */
  writeRole?: AdminRole;
  /** Receives an encapsulated instance prefixed with `/admin/api/v1/<id>`. */
  routes: (scope: FastifyInstance) => void | Promise<void>;
}
/** One forward-only SQL migration of an admin module. */
export interface AdminMigration {
  /** Positive integer, strictly ascending within a module. */
  version: number;
  name: string;
  sql: string;
}
/** Query access shared by the pool and a transaction client. Structural, so the SDK needs no `pg`. */
export interface AdminDbClient {
  query<R = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
}
/** PostgreSQL access of the admin plugin; only present with `CSP_ADMIN_DATABASE_URL`. */
export interface AdminDatabase extends AdminDbClient {
  /** Runs `fn` in one transaction: commit on success, rollback on error. */
  transaction<T>(fn: (client: AdminDbClient) => Promise<T>): Promise<T>;
  /** Applies pending migrations of `module` immediately; call it once per module during `setup`. */
  migrate(module: string, migrations: AdminMigration[]): Promise<void>;
  /** Never throws and never carries an error text. */
  health(): Promise<{ ok: boolean }>;
}
/** Thrown by `AdminContext.requireDb`; the admin plugin answers it with HTTP 503. */
export class StorageNotConfiguredError extends Error {
  readonly code = 'storage_not_configured';
  constructor(readonly module: string) {
    super(`Admin module ${module} needs CSP_ADMIN_DATABASE_URL`);
    this.name = 'StorageNotConfiguredError';
  }
}
/** Checks `code` instead of `instanceof`, because packages can bundle their own SDK copy. */
export function isStorageNotConfigured(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'storage_not_configured'
  );
}
/** Format of an admin realtime topic; the first segment is by convention the module id. */
export const ADMIN_TOPIC = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*){0,3}$/;
export const isAdminTopic = (topic: unknown): topic is string =>
  typeof topic === 'string' && topic.length <= 64 && ADMIN_TOPIC.test(topic);
/** Outcome of `AdminContext.authenticate`; failures carry no detail. */
export type AdminAuthResult =
  | {
      ok: true;
      identity: AdminIdentity;
      /** Token expiry in epoch milliseconds; `undefined` for the demo token. */
      expiresAt?: number;
    }
  | {
      ok: false;
      reason: 'unauthorized' | 'forbidden' | 'unavailable' | 'rateLimited';
    };
/** Per-topic behaviour for realtime transports. Without `authorize`, every authenticated admin may subscribe. */
export interface AdminTopicOptions {
  /** Current state for a new subscriber; a throwing or slow (5 s) provider rejects the subscription. */
  snapshot?: (identity: AdminIdentity) => unknown | Promise<unknown>;
  /** Checked once at subscribe time; `false` or a throw denies. */
  authorize?: (identity: AdminIdentity) => boolean | Promise<boolean>;
}
/** What a realtime plugin attaches to `AdminContext` to receive published events. */
export interface AdminTransport {
  publish(topic: string, payload: unknown): void;
}
/** Read interface of `admin-chats` (`admin.service('chats')`) for classification plugins. */
export interface AdminChatsReaderV1 {
  version: 1;
  /** `false`: no message text is stored, `listForClassification` returns nothing. */
  contentStored: boolean;
  retentionDays: number;
  /**
   * Conversations with `lastActivityAt` in `[lastActivityFrom, lastActivityTo]`,
   * ascending by `(lastActivityAt, id)`. Only user messages (at most 5 per
   * conversation, each cut to 1000 characters); conversations without user text
   * are left out. Times are epoch ms.
   */
  listForClassification(query: {
    lastActivityFrom: number;
    lastActivityTo: number;
    limit: number;
    after?: { at: number; id: string };
  }): Promise<{
    items: {
      id: string;
      startedAt: number;
      lastActivityAt: number;
      userMessages: string[];
    }[];
    next: { at: number; id: string } | null;
  }>;
}
/** Contract of the admin plugin, available as `ServerContext.admin`. */
export interface AdminContext {
  /** Only possible during plugin `setup`. Throws on an invalid or duplicate id. */
  registerModule(module: AdminModule): Promise<void>;
  modules: { has(id: string): boolean };
  /** Identity of a guarded request; throws outside one. */
  identity(request: FastifyRequest): AdminIdentity;
  /**
   * Publishes an admin event on a registered topic to the attached realtime
   * transport. A no-op without one; never throws, transport errors stay inside.
   */
  publish: (topic: string, payload: unknown) => void | Promise<void>;
  /** Verifies a bearer token with the same rules as the REST guard. Never throws for token problems. */
  authenticate(
    token: string,
    client?: { ip?: string },
  ): Promise<AdminAuthResult>;
  /** Registers a realtime topic (`isAdminTopic`); throws on an invalid or duplicate name. Unregistered topics are denied. */
  registerTopic(topic: string, options?: AdminTopicOptions): void;
  /** Lookup of a registered topic for transports. */
  topic(topic: string): AdminTopicOptions | undefined;
  /** Sets the transport behind `publish`; throws if one is already attached. */
  attachTransport(transport: AdminTransport): void;
  /** `undefined` without `CSP_ADMIN_DATABASE_URL` and in demo mode. */
  db?: AdminDatabase;
  /** `true` in demo mode (`CSP_DEMO=true`); the database stays off then. */
  demo: boolean;
  /** Returns `db` or throws `StorageNotConfiguredError` for `module`. */
  requireDb(module: string): AdminDatabase;
  /** Offers a service to other admin plugins; `name` matches `^[a-z][a-z0-9-]*$`. Throws on an invalid or duplicate name. */
  provideService(name: string, service: unknown): void;
  /** The service of that name, `undefined` if nobody provides it (yet). */
  service<T>(name: string): T | undefined;
}
/** A ticket as a source reports it; the admin tickets module counts it once per `source` and `externalId`. */
export interface TicketEvent {
  /** Stable and unique per source. */
  externalId: string;
  /** Equals the id of the provider that delivers the event. */
  source: string;
  /** When the ticket came into existence in the source, epoch ms. */
  createdAt: number;
  title: string;
  /** Source-defined, passed through unchanged. */
  severity?: number;
  /** Display text, localized by the provider. */
  status?: string;
  /** Absolute `http:` or `https:` URL without credentials. */
  href?: string;
}
/** A source of tickets, polled by the plugin `admin-tickets`. */
export interface TicketProvider {
  /** `^[a-z][a-z0-9-]*$`, unique. */
  id: string;
  /** Display name. */
  name: string;
  /** New or changed tickets since `since` (epoch ms); delivering more is fine, duplicates are dropped. */
  fetchSince(
    since: number,
    options: { signal: AbortSignal },
  ): Promise<TicketEvent[]>;
}
export interface TicketRegistry {
  /** Only possible during plugin `setup`. Throws on an invalid or duplicate id and after the server has started. */
  registerProvider(provider: TicketProvider): void;
}
/** A read-only tool for external agents, offered through the capability `mcp-tools`. */
export interface McpTool {
  /** `^[a-z][a-z0-9_]*$`, at most 64 characters, unique; start with the plugin id. */
  name: string;
  description: string;
  /** Arguments as a zod shape; omit for a tool without arguments. */
  inputSchema?: z.ZodRawShape;
  /** Returns JSON-serializable data. Throwing yields a generic error without details. */
  handler(args: Record<string, unknown>): Promise<unknown> | unknown;
}
export interface McpToolRegistry {
  /** Throws on an invalid or duplicate name. */
  register(tool: McpTool): void;
}
/** The contracts plugins offer each other. A plugin lists the ids it provides in `cspPlugin.provides`. */
export interface Capabilities {
  /** Fresh, real duty identities; never supplied by demo schedules. */
  duty: () => Promise<string[]>;
  /** Authentication supplied by the active support transport. */
  'chat-auth': (
    authorization?: string,
  ) => Promise<{ tenantId: string; userId: string }>;
  /** Provided by the plugin `admin-tickets`; sources register their tickets here. */
  'ticket-registry': TicketRegistry;
  /** Provided by the plugin `mcp`; plugins declare their read-only tools here. */
  'mcp-tools': McpToolRegistry;
}
export interface CapabilityRegistry {
  /** Only possible during plugin `setup`. Throws if `id` is already provided. */
  provide<K extends keyof Capabilities>(id: K, impl: Capabilities[K]): void;
  /** The implementation, `undefined` if no plugin provides it (yet). */
  get<K extends keyof Capabilities>(id: K): Capabilities[K] | undefined;
}
/** A registry for the server context; tests build their own contexts with it. */
export function createCapabilityRegistry(): CapabilityRegistry {
  const map = new Map<string, unknown>();
  return {
    provide(id, impl) {
      if (map.has(id)) throw new Error(`Capability already provided: ${id}`);
      map.set(id, impl);
    },
    get: (id) => map.get(id) as never,
  };
}
export interface ServerContext {
  locale: Locale;
  t: Translate;
  chat?: ChatEngine;
  /** Set by the admin plugin during its `setup`; `undefined` without it. */
  admin?: AdminContext;
  /** Contracts that plugins offer each other; see `Capabilities`. */
  capabilities: CapabilityRegistry;
  /** Ids of the installed server plugins; complete once all `setup` calls are done. */
  plugins: ReadonlySet<string>;
  /** Parsed `CSP_ALLOWED_ORIGINS`. */
  origins: readonly string[];
  app: FastifyInstance;
  env: Env;
  config: PublicConfig;
  fetch: typeof fetch;
  demo: boolean;
  cache: LiveCache;
  knowledge: Map<string, () => Promise<Source[]>>;
}
export interface ServerPlugin extends PluginMeta {
  /** Translations for this plugin; keys are `<plugin id>.<key>`. */
  messages?: Catalogs;
  configSchema: z.ZodTypeAny;
  setup: (ctx: ServerContext) => Promise<void> | void;
}
export function validatePlugins(
  plugins: (PluginMeta & { tools?: { name: string }[] })[],
) {
  const ids = new Set<string>();
  const toolNames = new Set<string>();
  for (const p of plugins) {
    if (!/^[a-z][a-z0-9-]*$/.test(p.id) || ids.has(p.id))
      throw new Error(`Invalid or duplicate plugin: ${p.id}`);
    if (!semver.satisfies(SDK_VERSION, p.sdkVersion))
      throw new Error(
        `Plugin ${p.id} needs SDK ${p.sdkVersion}; running ${SDK_VERSION}`,
      );
    ids.add(p.id);
    if (
      p.optionalRequires !== undefined &&
      (!Array.isArray(p.optionalRequires) ||
        p.optionalRequires.some(
          (id) => typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id),
        ))
    )
      throw new Error(`Plugin ${p.id} has invalid optionalRequires`);
    for (const tool of p.tools ?? []) {
      if (
        !WEBMCP_NAME.test(tool.name) ||
        !tool.name.startsWith(webMcpPrefix(p.id)) ||
        toolNames.has(tool.name)
      )
        throw new Error(`Invalid or duplicate WebMCP tool: ${tool.name}`);
      toolNames.add(tool.name);
    }
  }
  for (const p of plugins)
    for (const dep of p.requires ?? [])
      if (!ids.has(dep)) throw new Error(`Plugin ${p.id} requires ${dep}`);
}
export function safeUrl(value: string): string {
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  const u = new URL(value);
  if (u.username || u.password)
    throw new Error('Public URLs must not contain credentials');
  if (!['http:', 'https:'].includes(u.protocol))
    throw new Error('Only HTTP(S) URLs are allowed');
  return value;
}
export function activeShifts(shifts: Shift[], now = Date.now()) {
  return shifts.filter(
    (s) =>
      Number.isFinite(Date.parse(s.start)) &&
      Date.parse(s.start) <= now &&
      now < Date.parse(s.end),
  );
}
export function safeTimezone(tz: string) {
  const map: Record<string, string> = {
    'W. Europe Standard Time': 'Europe/Berlin',
    'GMT Standard Time': 'Europe/London',
    'Eastern Standard Time': 'America/New_York',
    'Pacific Standard Time': 'America/Los_Angeles',
    UTC: 'UTC',
  };
  try {
    const value = map[tz] ?? tz;
    new Intl.DateTimeFormat('de', { timeZone: value });
    return value;
  } catch {
    return 'Europe/Berlin';
  }
}
export function vCard(person: Person, organization: string) {
  const esc = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n|\r/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${esc(person.name)}`,
    `ORG:${esc(organization)}`,
    ...(person.role ? [`TITLE:${esc(person.role)}`] : []),
    ...(person.email ? [`EMAIL:${esc(person.email)}`] : []),
    ...person.phones.map((p) => `TEL;TYPE=WORK:${esc(p)}`),
    'END:VCARD',
  ];
  // RFC 2425: fold by UTF-8 octets, never through a multi-byte character.
  return (
    lines
      .map((line) => {
        let out = '',
          bytes = 0;
        for (const c of line) {
          const n = new TextEncoder().encode(c).length;
          if (bytes + n > 75) {
            out += '\r\n ';
            bytes = 1;
          }
          out += c;
          bytes += n;
        }
        return out;
      })
      .join('\r\n') + '\r\n'
  );
}
export class LiveCache {
  private values = new Map<string, { data: unknown; at: number }>();
  private pending = new Map<string, Promise<LiveData<unknown>>>();
  private failures = new Map<string, number>();
  constructor(
    public ttl = 30000,
    private clock = () => Date.now(),
  ) {}
  async get<T>(key: string, load: () => Promise<T>): Promise<LiveData<T>> {
    const current = this.values.get(key);
    const now = this.clock();
    if (current && now - current.at < this.ttl)
      return {
        data: current.data as T,
        updatedAt: new Date(current.at).toISOString(),
        stale: false,
      };
    if (now - (this.failures.get(key) ?? -Infinity) < this.ttl)
      return {
        data: (current?.data as T) ?? null,
        updatedAt: current ? new Date(current.at).toISOString() : null,
        stale: true,
        error: 'Datenquelle derzeit nicht erreichbar',
      };
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<LiveData<T>>;
    const request = (async (): Promise<LiveData<T>> => {
      try {
        const data = await load();
        const at = this.clock();
        this.values.set(key, { data, at });
        this.failures.delete(key);
        return { data, updatedAt: new Date(at).toISOString(), stale: false };
      } catch {
        this.failures.set(key, this.clock());
        return {
          data: (current?.data as T) ?? null,
          updatedAt: current ? new Date(current.at).toISOString() : null,
          stale: true,
          error: 'Datenquelle derzeit nicht erreichbar',
        };
      }
    })();
    this.pending.set(key, request);
    try {
      return await request;
    } finally {
      this.pending.delete(key);
    }
  }
}
export async function jsonRequest<T>(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetcher(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Provider HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export function dutyState(shifts: Shift[], now: number) {
  const valid = shifts.filter((s) => Date.parse(s.end) > Date.parse(s.start));
  const current = activeShifts(valid, now)
    .sort(
      (a, b) =>
        Date.parse(a.start) - Date.parse(b.start) ||
        a.userId.localeCompare(b.userId),
    )
    .filter(
      (s, i, all) => all.findIndex((other) => other.userId === s.userId) === i,
    );
  const next = valid
    .filter((s) => Date.parse(s.start) > now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  return { current, next };
}

export function nextShiftLabel(
  start: string,
  now: number,
  timezone: string,
  i18n: { locale: Locale; t?: Translate } = { locale: DEFAULT_LOCALE },
) {
  const t = i18n.t ?? createTranslator(i18n.locale, [sdkMessages]).t;
  const tag = intlLocale(i18n.locale);
  const timeZone = safeTimezone(timezone);
  const date = new Date(start);
  const dayNumber = (value: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(value);
    const part = (name: string) =>
      Number(parts.find((p) => p.type === name)!.value);
    return Date.UTC(part('year'), part('month') - 1, part('day')) / 86400000;
  };
  const days = dayNumber(date) - dayNumber(new Date(now));
  const time = date
    .toLocaleTimeString(tag, {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    })
    .replace(':00', '');
  const day =
    days === 0
      ? t('sdk.shift.today')
      : days === 1
        ? t('sdk.shift.tomorrow')
        : days === 2
          ? t('sdk.shift.dayAfter')
          : date.toLocaleDateString(tag, {
              timeZone,
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            });
  return t('sdk.shift.back', { day, time });
}
