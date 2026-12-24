import pc from 'picocolors';
import { readFileSync } from 'node:fs';

/** Farbfunktionen von picocolors (beachtet NO_COLOR, FORCE_COLOR und TTY). */
export type Colors = ReturnType<typeof pc.createColors>;

/** Standardfarben des Terminals; in Tests mit `createColors(bool)` ersetzbar. */
export const colors: Colors = pc;

/** Farbfunktionen mit festem An/Aus-Schalter (für Tests und `--no-color`-Pfade). */
export const createColors = (enabled: boolean): Colors =>
  pc.createColors(enabled);

/** Fehler für falsche Bedienung: zusätzlich zur Meldung wird ein Hilfe-Hinweis gezeigt. */
export class UsageError extends Error {}

const logo = [
  ' ██████╗███████╗██████╗ ',
  '██╔════╝██╔════╝██╔══██╗',
  '██║     ███████╗██████╔╝',
  '██║     ╚════██║██╔═══╝ ',
  '╚██████╗███████║██║     ',
  ' ╚═════╝╚══════╝╚═╝     ',
];

export const docsUrl = 'https://github.com/kieksme/csp/wiki';

/** Version des CLI-Pakets, aus der `package.json` neben `dist/` bzw. `src/`. */
export function cliVersion(): string {
  try {
    return JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ).version as string;
  } catch {
    return 'unbekannt';
  }
}

/** „CSP“ als ASCII-Art, jeder Buchstabe in eigener Farbe. */
export function banner(c: Colors = colors): string {
  const paint = [c.cyan, c.blue, c.magenta];
  return logo
    .map((line) =>
      [0, 8, 16]
        .map((start, i) => paint[i](line.slice(start, start + 8)))
        .join(''),
    )
    .join('\n');
}

const section = (c: Colors, title: string) => '\n' + c.bold(c.yellow(title));
const row = (c: Colors, left: string, right: string, width = 30) =>
  '  ' + c.green(left.padEnd(width)) + c.dim(right);

/** Vollständige Hilfe mit Logo, Befehlen, Optionen und Beispielen. */
export function help(c: Colors = colors, version = cliVersion()): string {
  return [
    banner(c),
    '',
    c.bold('Customer Service Portal') + c.dim('  ·  CLI v' + version),
    section(c, 'Verwendung'),
    '  ' + c.cyan('csp') + ' <befehl> [optionen]',
    section(c, 'Kundeninstanz'),
    row(c, 'init <verzeichnis>', 'Neue Instanz aus der Vorlage anlegen'),
    row(c, 'validate', 'Profil und Plugins prüfen'),
    row(c, 'inspect', 'Aufgelöste öffentliche Konfiguration anzeigen (JSON)'),
    row(c, 'migrate', 'Profil aus portal.plugins.json erzeugen'),
    section(c, 'Entwicklung & Betrieb'),
    row(c, 'dev', 'Frontend und API lokal starten'),
    row(c, 'build', 'Frontend (dist/) und API (dist-api/) bauen'),
    row(c, 'build-admin', 'Admin-Oberfläche (dist-api/admin/) bauen'),
    row(c, 'start', 'Gebaute API starten'),
    section(c, 'Plugins'),
    row(c, 'plugin list', 'Registrierte Plugins auflisten'),
    row(c, 'plugin add <paket>', 'Plugin installieren und registrieren'),
    row(c, 'plugin remove <name>', 'Plugin entfernen'),
    section(c, 'Optionen'),
    row(c, '--config <datei>', 'Profil (Standard: portal.config.json)'),
    row(c, '--mode <modus>', 'Vite-Modus für .env.[modus] (dev/build)'),
    row(
      c,
      '--production',
      'Strenge Prüfung auf Beispielwerte (validate/build)',
    ),
    row(c, '--json', 'validate: Ausgabe als JSON statt Zusammenfassung'),
    row(
      c,
      '--offline',
      'validate: scheitert bei Plugins mit externen Diensten',
    ),
    row(c, '-v, --version', 'Version anzeigen'),
    row(c, '-h, --help', 'Diese Hilfe anzeigen'),
    section(c, 'Beispiele'),
    '  ' + c.dim('$ ') + 'pnpm dlx @kieksme/csp-cli init mein-kundenportal',
    '  ' + c.dim('$ ') + 'pnpm exec csp validate --production',
    '  ' + c.dim('$ ') + 'pnpm exec csp plugin add @kieksme/csp-plugin-signl4',
    '',
    c.dim('Dokumentation: ') + c.underline(c.cyan(docsUrl)),
    '',
  ].join('\n');
}

export const success = (message: string, c: Colors = colors) =>
  `${c.green('✔')} ${message}`;
export const info = (message: string, c: Colors = colors) =>
  `${c.cyan('ℹ')} ${message}`;
export const warn = (message: string, c: Colors = colors) =>
  `${c.yellow('⚠')} ${message}`;
export const step = (message: string, c: Colors = colors) =>
  `${c.dim('›')} ${c.dim(message)}`;

/** Fehlermeldung für stderr; bei Bedienfehlern mit Verweis auf die Hilfe. */
export function failure(error: unknown, c: Colors = colors): string {
  const message = error instanceof Error ? error.message : String(error);
  const lines = [`${c.red('✖')} ${c.red(message)}`];
  if (error instanceof UsageError)
    lines.push(`  ${c.dim('Hilfe: ')}${c.cyan('csp --help')}`);
  return lines.join('\n');
}

/** Aufzählung der Plugin-Pakete für Terminals. */
export function pluginList(names: string[], c: Colors = colors): string {
  if (!names.length) return c.dim('  Keine Plugins registriert.');
  return [
    c.bold(`Plugins (${names.length})`),
    ...names.map((name) => `  ${c.cyan('•')} ${name}`),
  ].join('\n');
}

/** Zusammenfassung von `csp validate` für Terminals. */
export function validated(
  result: {
    id: string;
    plugins: string[];
    offline?: { review: string[] };
  },
  production: boolean,
  c: Colors = colors,
): string {
  const label = (text: string) => c.dim(text.padEnd(10));
  return [
    success(
      production
        ? c.bold('Profil gültig') + c.dim(' (Produktionsprüfung bestanden)')
        : c.bold('Profil gültig'),
      c,
    ),
    `  ${label('Instanz')}${result.id}`,
    `  ${label('Plugins')}${result.plugins.length ? result.plugins.join(', ') : c.dim('keine')}`,
    ...(result.offline
      ? [
          `  ${label('Offline')}${c.bold('keine externen Dienste')}`,
          ...(result.offline.review.length
            ? [
                `  ${label('Prüfen')}${result.offline.review.join(', ')} ${c.dim('(Ziel muss intern sein)')}`,
              ]
            : []),
        ]
      : []),
  ].join('\n');
}

/** Hinweise nach `csp init`. */
export function initialized(target: string, c: Colors = colors): string {
  const cmd = (text: string) => `  ${c.dim('$')} ${c.cyan(text)}`;
  return [
    banner(c),
    '',
    success(`Kundeninstanz angelegt: ${c.bold(target)}`, c),
    section(c, 'Nächste Schritte'),
    cmd('cd ' + target),
    cmd('cp .env.example .env') + c.dim('   # Provider konfigurieren'),
    cmd('pnpm install'),
    cmd('pnpm exec csp validate'),
    cmd('pnpm dev'),
    '',
    c.dim('Dokumentation: ') + c.underline(c.cyan(docsUrl)),
    '',
  ].join('\n');
}

/** Dauer menschenlesbar, z. B. `850 ms` oder `3.2 s`. */
export function duration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
