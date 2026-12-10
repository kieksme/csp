import type {
  AdminBrowserPlugin,
  AdminSection,
  Catalogs,
} from '@kieksme/csp-sdk';

/** Lazy loader of one module, so a module that throws on import cannot block the shell. */
export interface AdminModuleLoader {
  /** Package name; shown when the module cannot be loaded. */
  name: string;
  load: () => Promise<{ default: AdminBrowserPlugin }>;
}

/** A validated section together with the module it belongs to. */
export interface LoadedSection extends AdminSection {
  /** Server module id; without it the module counts as always configured. */
  module?: string;
}

export interface LoadedModules {
  sections: LoadedSection[];
  /** Package names of modules that could not be loaded or are malformed. */
  failed: string[];
  messages: Catalogs[];
}

const ID = /^[a-z][a-z0-9-]*$/;
// Paths below `/admin` that belong to the shell or the server.
const RESERVED = new Set(['auth', 'assets', 'api', 'ws']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isSection = (value: unknown): value is AdminSection =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  ID.test(value.id) &&
  !RESERVED.has(value.id) &&
  typeof value.label === 'string' &&
  typeof value.order === 'number' &&
  Number.isFinite(value.order) &&
  (typeof value.component === 'function' || isRecord(value.component));

/** Ascending by `order`, then by `id`. */
export const bySection = (a: AdminSection, b: AdminSection) =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Checks the loaded modules defensively (they are third-party code): invalid
 * sections and duplicates are skipped, a malformed module counts as failed.
 * The first section with an id wins, in plugin order.
 */
export function collectModules(
  names: string[],
  results: PromiseSettledResult<{ default: unknown }>[],
): LoadedModules {
  const sections: LoadedSection[] = [];
  const failed: string[] = [];
  const messages: Catalogs[] = [];
  const seen = new Set<string>();
  results.forEach((result, index) => {
    const plugin =
      result.status === 'fulfilled' ? result.value?.default : undefined;
    if (
      !isRecord(plugin) ||
      typeof plugin.id !== 'string' ||
      !ID.test(plugin.id) ||
      !Array.isArray(plugin.sections) ||
      (plugin.module !== undefined && typeof plugin.module !== 'string')
    ) {
      failed.push(names[index]);
      return;
    }
    if (isRecord(plugin.messages)) messages.push(plugin.messages as Catalogs);
    for (const section of plugin.sections) {
      if (!isSection(section) || seen.has(section.id)) {
        console.warn(`Admin section skipped in module ${names[index]}`);
        continue;
      }
      seen.add(section.id);
      sections.push({
        id: section.id,
        label: section.label,
        order: section.order,
        component: section.component,
        ...(typeof plugin.module === 'string' ? { module: plugin.module } : {}),
      });
    }
  });
  return { sections: sections.sort(bySection), failed, messages };
}

export async function loadModules(
  loaders: AdminModuleLoader[],
): Promise<LoadedModules> {
  const results = await Promise.allSettled(
    loaders.map((loader) => loader.load()),
  );
  return collectModules(
    loaders.map((loader) => loader.name),
    results,
  );
}

export type Route =
  | { kind: 'home' }
  | { kind: 'not-found' }
  | { kind: 'section'; section: LoadedSection };

/** `/admin/` is home, `/admin/<id>` a section; everything else is unknown. */
export function routeOf(path: string, sections: LoadedSection[]): Route {
  if (path === '/admin' || path === '/admin/' || path === '/admin/index.html')
    return { kind: 'home' };
  const id = /^\/admin\/([^/]+)\/?$/.exec(path)?.[1];
  const section = sections.find((candidate) => candidate.id === id);
  return section ? { kind: 'section', section } : { kind: 'not-found' };
}
