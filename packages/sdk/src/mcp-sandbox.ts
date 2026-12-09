/**
 * Sandbox proxy for MCP Apps (SEP-1865).
 *
 * MCP App HTML is untrusted code from an external server. It must never run in
 * the portal's origin, and it must not inherit the portal's strict CSP either
 * (`srcdoc` and `blob:` frames inherit the CSP of their creator, so inline
 * scripts of the app would be blocked). Therefore the host embeds this static
 * page as `<iframe sandbox="allow-scripts allow-forms">` (no
 * `allow-same-origin`, so its origin is opaque). The page is loaded by URL and
 * carries its own CSP; the app HTML runs in a nested `srcdoc` iframe inside it
 * and inherits that policy: no network, no navigation, inline code only.
 *
 * The page only relays `postMessage` between the host (its parent) and the
 * app (its inner frame). Envelope: `{ csp: 'host' | 'app', kind, ... }`.
 */
export const MCP_SANDBOX_FILE = 'mcp-sandbox.html';

/** Applied via meta tag and, where the host supports it, as response header. */
export const MCP_SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/**
 * Header form for hosts that set response headers. `frame-ancestors` is
 * ignored in a meta tag, and a gateway that sends one CSP on every response
 * (typically `frame-ancestors 'none'`) must special-case this path: with the
 * portal's policy the proxy page cannot even be framed.
 */
export const MCP_SANDBOX_HEADER_CSP = `${MCP_SANDBOX_CSP}; frame-ancestors 'self'`;

const relay = `(function () {
  var inner = null;
  function post(target, message) {
    target.postMessage(message, '*');
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source === window.parent) {
      if (!data || data.csp !== 'host') return;
      if (data.kind === 'load' && !inner && typeof data.html === 'string') {
        inner = document.createElement('iframe');
        inner.setAttribute('sandbox', 'allow-scripts allow-forms');
        inner.setAttribute('title', typeof data.title === 'string' ? data.title : '');
        inner.srcdoc = data.html;
        document.body.appendChild(inner);
      } else if (data.kind === 'rpc' && inner && inner.contentWindow) {
        post(inner.contentWindow, data.rpc);
      }
    } else if (inner && event.source === inner.contentWindow) {
      post(window.parent, { csp: 'app', kind: 'rpc', rpc: data });
    }
  });
  post(window.parent, { csp: 'app', kind: 'ready' });
})();`;

export function mcpSandboxHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${MCP_SANDBOX_CSP}">
<meta name="robots" content="noindex, nofollow">
<title>MCP App sandbox</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:normal}</style>
</head>
<body>
<script>${relay}</script>
</body>
</html>
`;
}
