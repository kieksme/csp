# @kieksme/csp-plugin-admin-chats

Part of the Customer Service Portal. Optional server plugin (id `admin-chats`) that records every AI chat request of `POST /api/v1/chat` and serves it through the read-only admin module `chats` below `/admin/api/v1/chats` (list, detail, statistics). It needs the `chat` plugin and loads after `admin` when that is installed; its separate admin browser export provides the read-only conversation view at `/admin/chats`, with filters, pagination, details and live updates (15-second REST polling without a live connection). Message content is rendered as plain text; the system colour scheme and all three instance locales are supported.

- Activation: without the `admin` plugin it does nothing (one warning); without `CSP_ADMIN_DATABASE_URL` the routes answer 503; with `CSP_DEMO=true` it serves synthetic seed data from memory and never stores what visitors type.
- Storage: PostgreSQL through the admin database (`admin_chats_*` tables, no IP address, user agent, header or identity column). Chat content is personal data: retention `CSP_ADMIN_CHATS_RETENTION_DAYS` (default 30, 1 to 365) and `CSP_ADMIN_CHATS_STORE_CONTENT` (default `true`; `false` stores no text).
- Admin view: `/admin/chats` polls the REST API while there is no live connection; `CSP_ADMIN_CHATS_POLL_SECONDS` sets the interval (default 15, 5 to 300). The view reads it from `GET /admin/api/v1/chats/settings`.
- Rejected requests (400, 409, 429) are not recorded.

Setup, routes, tables and the conversation mapping are in [docs/admin.md](../../docs/admin.md#modul-chats); data protection and the deletion concept are in [docs/security.md](../../docs/security.md#datenschutz-der-chat-aufzeichnung); configuration in [docs/configuration.md](../../docs/configuration.md#admin-chats).
