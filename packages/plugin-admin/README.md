# @kieksme/csp-plugin-admin

Part of the Customer Service Portal. Server plugin (id `admin`) that exposes a bearer-protected JSON API under `/admin/api/v1` on the existing API host, with `GET /admin/api/v1/me` and `GET /admin/api/v1/modules`, and serves an admin SPA under `/admin` (the instance build in `<cwd>/dist-api/admin`, else the packaged `dist/spa`; strict CSP, `GET /admin/client-config.json` for its settings). The SPA signs in with the OIDC authorization code flow and PKCE; tokens are kept in `sessionStorage` (bound to the tab, never `localStorage`; the demo token stays in memory only), see the token storage section in [docs/admin.md](../../docs/admin.md). Sign-in is OIDC only (presets `entra`, `keycloak`, `generic`); tokens are verified server-side, there is no local password. Modules can optionally use their own PostgreSQL database (`CSP_ADMIN_DATABASE_URL`, `AdminContext.db`). Modules add navigation sections through the browser module contract (`AdminBrowserPlugin`, see below). The optional plugin `@kieksme/csp-plugin-admin-realtime` adds the `/admin/ws` hub (server only); the browser side of `/admin/ws` and a dark theme are not included yet.

Configuration (`CSP_ADMIN_*`, including the optional `CSP_ADMIN_DATABASE_URL`), database and migrations, identity provider setup, the demo login and the reverse-proxy note (route `/admin`, including static files, to the API host) are in [docs/admin.md](../../docs/admin.md). Without an identity provider the API host refuses to start, except in demo mode (`CSP_DEMO=true` without any `CSP_ADMIN_OIDC_*` value; never in production).

## Module contract

Other plugins read `ctx.admin` (`AdminContext` from `@kieksme/csp-sdk`) in `setup`:

- `registerModule({ id, routes })`: routes live below `/admin/api/v1/<id>` and are always behind the authentication guard.
- `modules.has(id)` and `identity(request)`.
- `publish(topic, payload)`: hands an event on a registered topic to the attached realtime transport; a no-op without one, never throws.
- `registerTopic(topic, { snapshot?, authorize? })` and `topic(topic)`: the topic registry for realtime transports (works with or without `admin-realtime`; unregistered topics are denied).
- `authenticate(token, { ip? })`: verifies a bearer token with the REST guard's rules and returns `{ ok: true, identity, expiresAt? }` or `{ ok: false, reason }`; never throws for token problems.
- `attachTransport({ publish })`: sets the transport behind `publish` (used by `admin-realtime`; one transport only).
- `db` (`AdminDatabase`: `query`, `transaction`, `migrate(module, migrations)`, `health`): optional PostgreSQL access from `CSP_ADMIN_DATABASE_URL` (a runtime secret, `postgres://` or `postgresql://`). It is `undefined` without the URL and in demo mode (`demo` is `true` there; the URL is ignored). Migrations run when `migrate` is called, are recorded with a checksum in `csp_admin_migrations` and serialized by an advisory lock.
- `requireDb(module)` returns `db` or throws `StorageNotConfiguredError`; the plugin answers it in module routes with HTTP 503 "Storage not configured".
- Declare `requires: ['admin']`, or `optionalRequires: ['admin']` when the admin part is optional.

## Browser module contract

A module's browser part is an `AdminBrowserPlugin` from `@kieksme/csp-sdk`: `module` (id of the server module; without it the module counts as always configured), `sections` (`id`, `label`, `order`, `component`) and optional `messages`. Components receive an `AdminBrowserContext` (`locale`, `t`, `identity` without token, `api`). The `api` client adds the bearer token, only talks to `/admin/api/v1/…` on the same origin and allows `GET` and `POST`. Sections show up as `/admin/<id>`; a section whose server module is not registered shows "Module not configured", a module that fails to load is named on the start page.

Two ways to ship the browser part: a package `csp-plugin-admin-<name>` exports it as `./browser` (the CLI keeps it out of the public `portal.browser.ts`), an existing plugin with `cspPlugin.admin` exports it as `./admin`. Module code runs in the same document as the shell and is trusted code from installed packages; the strict CSP still applies.

Admin parts are built into the SPA per instance: `csp build-admin` (called by `csp build` when the plugin is installed) writes `dist-api/admin/`, which the server prefers over the packaged `dist/spa`. Details, states and security notes: [docs/admin.md](../../docs/admin.md#browser-modulvertrag).
