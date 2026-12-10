# @kieksme/csp-plugin-admin-realtime

Part of the Customer Service Portal. Optional server plugin (id `admin-realtime`, loads after `admin`) that adds `GET /admin/ws` (WebSocket) to the existing Fastify host and replaces the no-op `AdminContext.publish` of [`@kieksme/csp-plugin-admin`](../plugin-admin/README.md) with an in-process hub. Server only: the browser export has no UI, and the browser hook, connection status and polling fallback are not included yet. Without the `admin` plugin it does nothing.

Protocol, close codes, topic registration, limits, the origin rule, the token handoff and reverse-proxy notes are in [docs/admin.md](../../docs/admin.md#echtzeit-updates-adminws). The `CSP_ADMIN_WS_*` variables are in [docs/configuration.md](../../docs/configuration.md#admin-realtime-plugin); they are only validated when this plugin is installed.

- Handshake: strict `Origin` check before the upgrade (own origin plus `CSP_ADMIN_WS_ALLOWED_ORIGINS`), then the first message `{ "type": "auth", "token" }`. The token never appears in the URL or in logs.
- Topics are registered through `ctx.admin.registerTopic(topic, { snapshot?, authorize? })` (default deny) and fed through `ctx.admin.publish(topic, payload)`. Subscribers get `subscribed` (with `seq` and optional `snapshot`), `event` and `rejected` messages.
- Limits and timeouts (connections, subscriptions, message size, send buffer, heartbeat, idle and auth timeout) are configurable and validated at startup; rejections carry only a close code.
- The hub lives in the API process: run one API replica with the `Recreate` strategy. There is no broker; events are lost on restart and clients resync through the snapshot.
- No user-visible text is produced (close codes and machine codes only, logs are in English), so there is no message catalog.

Not registered in `apps/demo`, `apps/northstar` or the customer template; add it to an instance with `csp plugin add @kieksme/csp-plugin-admin-realtime`.
