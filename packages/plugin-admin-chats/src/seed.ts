import { HOUR_MS, type ChatResult } from './store.js';
import type { SeedConversation } from './memory.js';

const DAY_MS = 24 * HOUR_MS;
// Synthetic demo conversations: age of the last request, result, number of requests.
const PLAN: { ago: number; result: ChatResult; requests: number }[] = [
  { ago: 1 * HOUR_MS, result: 'ok', requests: 2 },
  { ago: 2.5 * HOUR_MS, result: 'ok', requests: 1 },
  { ago: 4 * HOUR_MS, result: 'error', requests: 2 },
  { ago: 7 * HOUR_MS, result: 'ok', requests: 3 },
  { ago: 11 * HOUR_MS, result: 'aborted', requests: 1 },
  { ago: 15 * HOUR_MS, result: 'ok', requests: 1 },
  { ago: 22 * HOUR_MS, result: 'ok', requests: 2 },
  { ago: 2 * DAY_MS, result: 'ok', requests: 1 },
  { ago: 4 * DAY_MS, result: 'error', requests: 1 },
  { ago: 6 * DAY_MS, result: 'ok', requests: 2 },
];
const uuid = (kind: number, n: number, r = 0) =>
  `00000000-0000-4000-8000-${kind}${String(n).padStart(3, '0')}${String(r).padStart(8, '0')}`;

/** Clearly synthetic conversations for the demo; no real names or data. */
export function demoSeed(now: number): SeedConversation[] {
  return PLAN.map(({ ago, result, requests }, n) => {
    const last = now - ago;
    const events: SeedConversation['events'] = [];
    const messages: SeedConversation['messages'] = [];
    for (let r = 0; r < requests; r++) {
      // The last request ends the conversation with `result`; earlier ones succeeded.
      const final = r === requests - 1;
      const at = last - (requests - 1 - r) * 4 * 60_000;
      const requestId = uuid(2, n + 1, r + 1);
      const ok = !final || result === 'ok';
      events.push({
        requestId,
        at,
        result: final ? result : 'ok',
        durationMs: 1800 + n * 120 + r * 300,
        provider: 'demo',
        responderRole: n % 2 ? 'service-team' : 'on-duty',
        sourceIds: ['schedule', 'status'],
      });
      messages.push({
        requestId,
        role: 'user',
        content: `Beispielanfrage ${n + 1}.${r + 1}: Synthetische Frage zum Dienstplan.`,
        at: at - 2000,
      });
      if (ok)
        messages.push({
          requestId,
          role: 'assistant',
          content: `Beispielantwort ${n + 1}.${r + 1}: Synthetische Antwort ohne echte Daten.`,
          at,
        });
    }
    return {
      id: uuid(1, n + 1),
      status: result,
      startedAt: events[0].at - 2000,
      lastActivityAt: last,
      messages,
      events,
    };
  });
}
