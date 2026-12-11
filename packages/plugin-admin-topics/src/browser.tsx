import { cspPlugin } from '../package.json';
import type { BrowserPlugin } from '@kieksme/csp-sdk';
// The topics module is server-only for now; the browser export has no UI.
export default {
  id: 'admin-topics',
  sdkVersion: cspPlugin.sdkVersion,
  sections: [],
} satisfies BrowserPlugin;
