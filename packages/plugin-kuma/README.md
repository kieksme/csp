# @kieksme/csp-plugin-kuma

Part of the Customer Service Portal. See the product README and docs/plugin-sdk.md for configuration and usage.

WebMCP tool (read-only): `kuma_get_status`; stale data is flagged with `stale`. See [WebMCP](../../docs/webmcp.md).

## Admin part

With the plugin `admin` installed, the package also provides an admin part (`cspPlugin.admin: "./admin"`, `optionalRequires: ["admin"]`): the server module `kuma` with `GET /admin/api/v1/kuma/status`, the realtime topic `kuma.status` and one poller per process, plus the browser section "Status" in the admin portal (`./admin`). Without `admin` nothing changes. The view updates live when `admin-realtime` is installed and by polling the route otherwise.

- `CSP_ADMIN_STATUS_INTERVAL_SECONDS`: optional, whole number from 5 to 300, default 30; only evaluated with `admin`. The poller bypasses the 30 s cache of the public route, so Kuma sees at most one poll per interval from it.
- Events are published only when monitors, incident, `stale` or `configured` change. If Kuma fails, the last state stays and is flagged `stale`.

See docs/admin.md (Admin-Teil von Kuma) and docs/configuration.md.
