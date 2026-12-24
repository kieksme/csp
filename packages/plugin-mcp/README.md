# @kieksme/csp-plugin-mcp

Offers `/mcp` for external agents (Codex, VS Code and other MCP clients) over stateless Streamable HTTP. Installing the plugin enables the endpoint; without it `/mcp` is 404.

The plugin brings no tools of its own beyond `portal_get_info`. Other plugins declare their read-only tools through the capability `mcp-tools` (`ctx.capabilities.get('mcp-tools')?.register(...)`, with `optionalRequires: ['mcp']` for the load order). Set `CSP_MCP_TOKEN` (at least 32 characters) to require a bearer token. See [MCP for external agents](../../docs/mcp.md).
