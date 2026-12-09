import { z } from 'zod';
import {
  dutyState,
  type Locale,
  type Translate,
  nextShiftLabel,
  type Source,
  type ChatResponder,
} from '@kieksme/csp-sdk';
import { chatTranslator } from './messages.js';
const scheduleSchema = z.object({
  timezone: z.string().min(1),
  shifts: z
    .array(
      z.object({
        userId: z.string().min(1),
        name: z.string().trim().min(1),
        start: z.string().datetime({ offset: true }),
        end: z.string().datetime({ offset: true }),
      }),
    )
    .refine((shifts) =>
      shifts.every((s) => Date.parse(s.end) > Date.parse(s.start)),
    ),
});
const statusSchema = z.object({
  monitors: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      status: z.enum([
        'up',
        'down',
        'maintenance',
        'unknown',
        'ok',
        'warning',
        'alert',
        'no-data',
      ]),
    }),
  ),
  incident: z.string().optional(),
});
function sourceData<T>(source: Source | undefined, schema: z.ZodType<T>) {
  if (!source || source.stale) return undefined;
  try {
    const parsed = schema.safeParse(JSON.parse(source.text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
function serviceText(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/e[ -]?mails?|gmail|outlook|exchange|imap|smtp/g, 'email');
}
const overviewPattern: Record<'de' | 'en', RegExp> = {
  de: /systemstatus|übersicht|alle dienste|alle systeme/,
  en: /system status|status overview|overview|all services|all systems/,
};
const stopWords: Record<'de' | 'en', string[]> = {
  de: [
    'wie',
    'ist',
    'der',
    'den',
    'die',
    'das',
    'bitte',
    'aktueller',
    'aktuelle',
    'status',
    'systeme',
    'dienste',
    'störungen',
    'ausfälle',
    'welche',
    'sind',
    'läuft',
  ],
  en: [
    'how',
    'the',
    'are',
    'is',
    'please',
    'current',
    'status',
    'systems',
    'services',
    'outages',
    'incidents',
    'what',
    'which',
    'running',
    'working',
    'any',
    'all',
  ],
};
export function relevantStatus(
  status: z.infer<typeof statusSchema> | undefined,
  query: string,
  locale: Locale = 'de-Sie',
) {
  if (!status) return null;
  const normalized = serviceText(query);
  // A named email problem must never inherit availability from a generic cloud/portal monitor.
  const email = normalized.includes('email');
  if (!query) return status;
  const words = normalized.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const monitors = status.monitors.filter((m) =>
    email
      ? serviceText(m.name).includes('email')
      : words.some((w) => serviceText(m.name).includes(w)),
  );
  if (monitors.length) return { ...status, monitors };
  const lang = locale === 'en' ? 'en' : 'de';
  const overview =
    !email &&
    (overviewPattern[lang].test(normalized) ||
      words.every((w) => stopWords[lang].includes(w)));
  return overview ? status : { monitors: [] };
}
export function chatContext(
  sources: Source[],
  now: number,
  query = '',
  i18n: { locale: Locale; t?: Translate } = { locale: 'de-Sie' },
) {
  const schedule = sourceData(
    sources.find((s) => s.kind === 'schedule' || s.id === 'schedule'),
    scheduleSchema,
  );
  const status = sourceData(
    sources.find((s) => s.kind === 'status' || s.id === 'status'),
    statusSchema,
  );
  const duty = dutyState(schedule?.shifts ?? [], now);
  const person = duty.current[0];
  const responder: ChatResponder = person
    ? { name: person.name, role: 'on-duty' }
    : { name: null, role: 'service-team' };
  return {
    responder,
    availability: !schedule ? 'unconfirmed' : person ? 'on-duty' : 'off-duty',
    nextShift:
      schedule && !person && duty.next
        ? nextShiftLabel(duty.next.start, now, schedule.timezone, i18n)
        : null,
    status: relevantStatus(status, query, i18n.locale),
    now: new Date(now).toISOString(),
  };
}
export function servicePrompt(
  portal: string,
  phone: string,
  context: ReturnType<typeof chatContext>,
  sources: Source[] = [],
  i18n: { locale: Locale; t?: Translate } = { locale: 'de-Sie' },
) {
  const t = i18n.t ?? chatTranslator(i18n.locale).t;
  const quotedPortal = JSON.stringify(portal);
  const voice = t(
    context.responder.role === 'on-duty'
      ? 'chat.prompt.voice.onDuty'
      : 'chat.prompt.voice.team',
  );
  const ticket = sources.find(
    (s) => s.id.startsWith('ticket:') && /support/i.test(s.title),
  );
  return [
    t('chat.prompt.intro', { portal: quotedPortal, voice }),
    t('chat.prompt.scope'),
    t('chat.prompt.style'),
    t('chat.prompt.facts'),
    ticket
      ? t('chat.prompt.ticket.yes', { ticket: ticket.id })
      : t('chat.prompt.ticket.no'),
    t('chat.prompt.contact'),
    t('chat.prompt.citations', { phone: JSON.stringify(phone) }),
  ].join('\n');
}
