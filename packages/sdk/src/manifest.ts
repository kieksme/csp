import { z } from 'zod';

/** Rolle eines Plugins im Produkt; bestimmt, wo es in Doku und Katalog erscheint. */
export const PLUGIN_KINDS = [
  'connector',
  'content',
  'channel',
  'assistant',
  'admin',
  'admin-module',
  'analytics',
] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];

/**
 * Ausgehender Netzwerkverkehr des Plugins:
 * - `none`: keine Verbindung zu Fremdsystemen (nur Instanz und eigene Datenbank).
 * - `operator`: nur Ziele, die der Betreiber konfiguriert (eigener Kuma, Ollama,
 *   Identitätsanbieter). Können intern sein, das Ziel muss geprüft werden.
 * - `external`: spricht konstruktionsbedingt mit einem Drittanbieter-Dienst.
 */
export const PLUGIN_EGRESS = ['none', 'operator', 'external'] as const;
export type PluginEgress = (typeof PLUGIN_EGRESS)[number];

const pluginId = /^[a-z][a-z0-9-]*$/;
const idList = z.array(z.string().regex(pluginId));

const manifestSchema = z
  .object({
    id: z.string().regex(pluginId),
    sdkVersion: z.string().min(1),
    requires: idList.optional(),
    optionalRequires: idList.optional(),
    browser: z.literal('./browser'),
    server: z.literal('./server'),
    admin: z.literal('./admin').optional(),
    kind: z.enum(PLUGIN_KINDS),
    /** Fähigkeiten, die das Plugin der Instanz bereitstellt (kleingeschrieben, mit Bindestrich). */
    provides: z
      .array(z.string().regex(pluginId))
      .max(32)
      .refine((list) => new Set(list).size === list.length, {
        message: 'duplicate capability',
      }),
    egress: z.enum(PLUGIN_EGRESS),
  })
  .strict();

export type PluginManifest = z.infer<typeof manifestSchema>;

/** Prüft den `cspPlugin`-Block aus der package.json eines Plugins. Wirft mit Paketname und Feldpfad. */
export function parsePluginManifest(
  value: unknown,
  packageName: string,
): PluginManifest {
  const result = manifestSchema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = ['cspPlugin', ...issue.path].join('.');
  throw new Error(`${packageName}: invalid ${path}: ${issue.message}`);
}

export interface OfflineReport {
  /** Plugins, die konstruktionsbedingt externe Dienste ansprechen. */
  blocked: string[];
  /** Plugins mit Betreiberziel: das konfigurierte Ziel muss intern sein. */
  review: string[];
}

/** Bewertet, ob eine Plugin-Auswahl ohne Außenkommunikation betrieben werden kann. */
export function assessOffline(
  plugins: { name: string; manifest: Pick<PluginManifest, 'egress'> }[],
): OfflineReport {
  return {
    blocked: plugins
      .filter((p) => p.manifest.egress === 'external')
      .map((p) => p.name),
    review: plugins
      .filter((p) => p.manifest.egress === 'operator')
      .map((p) => p.name),
  };
}
