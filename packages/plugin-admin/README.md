# @kieksme/csp-plugin-admin

Part of the Customer Service Portal. Server plugin (id `admin`) that exposes a bearer-protected JSON API under `/admin/api/v1` on the existing API host, with `GET /admin/api/v1/me`, and serves a prebuilt admin SPA under `/admin` (`dist/spa`, strict CSP, `GET /admin/client-config.json` for its settings). The SPA signs in with the OIDC authorization code flow and PKCE; tokens are kept in `sessionStorage` (bound to the tab, never `localStorage`; the demo token stays in memory only), see the token storage section in [docs/admin.md](../../docs/admin.md). Sign-in is OIDC only (presets `entra`, `keycloak`, `generic`); tokens are verified server-side, there is no local password. Modules can optionally use their own PostgreSQL database (`CSP_ADMIN_DATABASE_URL`, `AdminContext.db`). Not included yet: the browser module contract, `/admin/ws` and a dark theme.

Configuration (`CSP_ADMIN_*`, including the optional `CSP_ADMIN_DATABASE_URL`), database and migrations, identity provider setup, the demo login and the reverse-proxy note (route `/admin`, including static files, to the API host) are in [docs/admin.md](../../docs/admin.md). Without an identity provider the API host refuses to start, except in demo mode (`CSP_DEMO=true` without any `CSP_ADMIN_OIDC_*` value; never in production).

## Module contract

Other plugins read `ctx.admin` (`AdminContext` from `@kieksme/csp-sdk`) in `setup`:

- `registerModule({ id, routes })`: routes live below `/admin/api/v1/<id>` and are always behind the authentication guard.
- `modules.has(id)`, `identity(request)` and a no-op `publish(topic, payload)`.
- `db` (`AdminDatabase`: `query`, `transaction`, `migrate(module, migrations)`, `health`): optional PostgreSQL access from `CSP_ADMIN_DATABASE_URL` (a runtime secret, `postgres://` or `postgresql://`). It is `undefined` without the URL and in demo mode (`demo` is `true` there; the URL is ignored). Migrations run when `migrate` is called, are recorded with a checksum in `csp_admin_migrations` and serialized by an advisory lock.
- `requireDb(module)` returns `db` or throws `StorageNotConfiguredError`; the plugin answers it in module routes with HTTP 503 "Storage not configured".
- Declare `requires: ['admin']`, or `optionalRequires: ['admin']` when the admin part is optional.
