# @kieksme/csp-plugin-kuma

Part of the Customer Service Portal. See the product README and docs/plugin-sdk.md for configuration and usage.

WebMCP tool (read-only): `kuma_get_status`; stale data is flagged with `stale`. See [WebMCP](../../docs/webmcp.md).

## Status band (90 days)

Each monitor card shows a band of up to 90 daily bars (`Monitor.days`, UTC days, oldest first). The plugin derives it from the heartbeats of the public status page; there is no new source, secret or option. A day counts the heartbeats with status down, up and maintenance (pending and unknown codes are ignored): no counted heartbeat is `nodata`, no down heartbeat is `ok` (maintenance is not a disruption), fewer than 50 % down is `partial`, otherwise `outage`. In live operation Kuma only returns its most recent heartbeats, so the band is mostly neutral. The uptime next to the band is still Kuma's 24 h value. Demo mode shows a complete, deterministic history; recording daily values is a later ticket. The chat knowledge source and `kuma_get_status` omit `days`; `GET /api/v1/status` includes it.

## Admin part

With the plugin `admin` installed, the package also provides an admin part (`cspPlugin.admin: "./admin"`, `optionalRequires: ["admin"]`): the server module `kuma` with `GET /admin/api/v1/kuma/status`, the realtime topic `kuma.status` and one poller per process, plus the browser section "Status" in the admin portal (`./admin`). Without `admin` nothing changes. The view updates live when `admin-realtime` is installed and by polling the route otherwise.

- `CSP_ADMIN_STATUS_INTERVAL_SECONDS`: optional, whole number from 5 to 300, default 30; only evaluated with `admin`. The poller bypasses the 30 s cache of the public route, so Kuma sees at most one poll per interval from it.
- Events are published only when monitors, incident, `stale` or `configured` change. If Kuma fails, the last state stays and is flagged `stale`.

See docs/admin.md (Admin-Teil von Kuma) and docs/configuration.md.

## Hour strip (24 hours, demo mode)

Each monitor with `Monitor.hours` (24 entries of `{ hour, status }`, UTC hours, oldest first, status `up`, `down`, `maintenance` or `unknown`) also shows a 24-segment strip below the 90-day band. Only demo mode provides `hours` (an outage hour for "Kundenportal", a maintenance window for "Cloud-Infrastruktur"); live operation does not yet, so no strip is shown there. Every day bar and hour segment shows a custom tooltip (`role="tooltip"`, linked via `aria-describedby`) with the monitor name, the point in time (UTC) and the status with a colour marker. It opens on hover, keyboard focus (segments are tabbable) and tap, and closes with Escape or a tap elsewhere; there is no native `title`. The chat knowledge source and `kuma_get_status` omit `hours`; `GET /api/v1/status` includes it.
