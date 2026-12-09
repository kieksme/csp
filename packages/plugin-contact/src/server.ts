import { cspPlugin } from '../package.json';
import { z } from 'zod';
import type { ServerPlugin } from '@kieksme/csp-sdk';
import { contactMessages } from './messages.js';
export default {
  id: 'contact',
  sdkVersion: cspPlugin.sdkVersion,
  messages: contactMessages,
  configSchema: z.object({ CSP_CONTACT_PHONE: z.string().min(3) }),
  setup() {},
} satisfies ServerPlugin;
