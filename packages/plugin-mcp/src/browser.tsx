import { cspPlugin } from '../package.json';
import type { BrowserPlugin } from '@kieksme/csp-sdk';
// Server-only plugin; the browser export has no UI.
export default {
  id: 'mcp',
  sdkVersion: cspPlugin.sdkVersion,
  sections: [],
} satisfies BrowserPlugin;
