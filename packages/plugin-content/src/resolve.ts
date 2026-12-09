import type { Content, PublicConfig, Translate } from '@kieksme/csp-sdk';

export interface ResolvedContent {
  processes: { id: string; title: string; text: string; href?: string }[];
  tickets: {
    id?: string;
    title: string;
    description: string;
    href: string;
    template?: string;
  }[];
  faq: { id: string; category: string; question: string; answer: string }[];
}

/**
 * Fills text fields of `content.json` entries from the module catalog by `id`.
 * Explicit strings in `content.json` win; missing keys throw so a typo in an
 * instance repo fails loudly at startup instead of rendering a raw key.
 */
export function resolveContent(
  content: Content,
  config: Pick<PublicConfig, 'phoneLabel'>,
  i18n: { t: Translate; has: (key: string) => boolean } | Translate,
): ResolvedContent {
  const t = typeof i18n === 'function' ? i18n : i18n.t;
  const params = { hotline: config.phoneLabel };
  const pick = (
    explicit: string | undefined,
    key: string,
    optional = false,
  ): string => {
    if (explicit !== undefined) return explicit;
    const value = t(key, params);
    if (value === key) {
      if (optional) return '';
      throw new Error(`Missing translation for content entry: ${key}`);
    }
    return value;
  };
  return {
    processes: content.processes.map((p) => ({
      id: p.id,
      title: pick(p.title, `content.process.${p.id}.title`),
      text: pick(p.text, `content.process.${p.id}.text`),
      href: p.href,
    })),
    tickets: content.tickets.map((x) => {
      const id = x.id;
      const key = (field: string) => `content.ticket.${id}.${field}`;
      const template = id
        ? pick(x.template, key('template'), true) || undefined
        : x.template;
      return {
        id,
        title: id ? pick(x.title, key('title')) : (x.title ?? ''),
        description: id
          ? pick(x.description, key('description'))
          : (x.description ?? ''),
        href: x.href,
        template,
      };
    }),
    faq: content.faq.map((f) => ({
      id: f.id,
      category: pick(f.category, `content.faq.${f.id}.category`),
      question: pick(f.question, `content.faq.${f.id}.question`),
      answer: pick(f.answer, `content.faq.${f.id}.answer`),
    })),
  };
}
