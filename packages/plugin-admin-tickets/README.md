# @kieksme/csp-plugin-admin-tickets

Part of the Customer Service Portal. Optional server plugin (id `admin-tickets`, module `tickets`) that counts tickets from any number of optional sources and serves them through the read-only admin module `tickets` below `/admin/api/v1/tickets` (summary, series, list). It needs the `admin` plugin. The `./browser` export is the admin part (`AdminBrowserPlugin`): an admin section "Tickets" with the total, the counts per source and the latest tickets. It is built into the admin SPA by `csp build-admin` and therefore stays out of `portal.browser.ts` and the public portal bundle.

- Sources: other plugins register a `TicketProvider` through `ctx.capabilities.get('ticket-registry')?.registerProvider(...)` (`optionalRequires: ['admin-tickets']`); `@kieksme/csp-plugin-signl4` does so, read-only. A poller calls every provider every 60 seconds with its own 15 second timeout; one failing source shows as `failed` and never as 0, the others keep running.
- Counting: a ticket counts once per (`source`, `externalId`), by its creation time in the source, not by when the portal first saw it. Events are validated one by one; unusable links are dropped, other invalid events discarded.
- Activation: without `CSP_ADMIN_DATABASE_URL` the routes answer 503; with `CSP_DEMO=true` it serves synthetic tickets from memory.
- Storage: PostgreSQL through the admin database (table `admin_tickets_events`; no description text, IP address or identity column). Ticket titles can contain personal data: retention `CSP_ADMIN_TICKETS_RETENTION_DAYS` (default 30, 1 to 365).
- Not included: support handovers as a source (follow-up), Jira or Zammad, the browser hook for realtime topics.

Setup, provider guide, routes and the table are in [docs/admin.md](../../docs/admin.md#modul-tickets); the API in [docs/api.md](../../docs/api.md#admin-tickets-api); data protection and the deletion concept in [docs/security.md](../../docs/security.md#datenschutz-der-ticket-erfassung); configuration in [docs/configuration.md](../../docs/configuration.md#admin-tickets).
