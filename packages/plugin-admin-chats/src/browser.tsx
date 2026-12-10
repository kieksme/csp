import { cspPlugin } from '../package.json';
import type { BrowserPlugin } from '@kieksme/csp-sdk';
// The chats module is server-only for now; the browser export has no UI.
export default {
  id: 'admin-chats',
  sdkVersion: cspPlugin.sdkVersion,
  sections: [],
} satisfies BrowserPlugin;
