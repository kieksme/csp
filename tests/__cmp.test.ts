import { it, expect } from 'vitest';
import * as o from '../packages/plugin-chat/src/__orig_context.ts';
import * as n from '/home/user/csp/packages/plugin-chat/src/context.ts';
it('same', () => {
  const src = [{ id: 'ticket:1', title: 'Support', text: '' }];
  for (const w of [Date.parse('2026-10-06T08:00:00Z')]) {
    const c = o.chatContext([], w);
    const c2 = n.chatContext([], w);
    expect(n.servicePrompt('A', '1', c2, src)).toBe(o.servicePrompt('A', '1', c, src));
    expect(n.servicePrompt('A', '1', c2)).toBe(o.servicePrompt('A', '1', c));
    const od = { ...c, responder: { name: 'Lena', role: 'on-duty' as const } };
    const nd = { ...c2, responder: od.responder };
    expect(n.servicePrompt('A', '1', nd as never)).toBe(o.servicePrompt('A', '1', od as never));
  }
});
