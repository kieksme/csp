// Erzeugt Paketlisten aus den package.json der Pakete: die Übersicht in der README
// und die Tabelle zu Art, Fähigkeiten und Außenkommunikation in docs/plugins.md.
// `node scripts/sync-readme-packages.mjs` schreibt, `--check` prüft nur.
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const FIRST = ['sdk', 'core', 'cli'];
const EGRESS = {
  none: 'keine',
  operator: 'Ziel vom Betreiber',
  external: 'externer Dienst',
};

async function readPackages() {
  const rows = [];
  for (const dir of await readdir(new URL('packages/', root))) {
    const pkg = JSON.parse(
      await readFile(new URL(`packages/${dir}/package.json`, root), 'utf8'),
    );
    if (!pkg.description) throw new Error(`${pkg.name}: description fehlt`);
    rows.push({ dir, pkg });
  }
  const rank = (dir) =>
    FIRST.includes(dir) ? FIRST.indexOf(dir) : FIRST.length;
  return rows.sort(
    (a, b) => rank(a.dir) - rank(b.dir) || a.dir.localeCompare(b.dir),
  );
}

const code = (text) => `\`${text}\``;

export async function buildTable() {
  const rows = await readPackages();
  return [
    '| Paket | Plugin-ID | Aufgabe |',
    '| --- | --- | --- |',
    ...rows.map(
      ({ pkg }) =>
        `| ${code(pkg.name)} | ${pkg.cspPlugin ? code(pkg.cspPlugin.id) : ''} | ${pkg.description} |`,
    ),
  ].join('\n');
}

export async function buildPluginTable() {
  const rows = (await readPackages()).filter(({ pkg }) => pkg.cspPlugin);
  return [
    '| Plugin | Art | Fähigkeiten | Außenkommunikation |',
    '| --- | --- | --- | --- |',
    ...rows.map(({ pkg }) => {
      const m = pkg.cspPlugin;
      return `| ${code(m.id)} | ${code(m.kind)} | ${m.provides.map(code).join(', ')} | ${EGRESS[m.egress]} |`;
    }),
  ].join('\n');
}

export function replaceBlock(text, table, name = 'packages') {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < from)
    throw new Error(`Marker ${start} und ${end} fehlen`);
  return `${text.slice(0, from + start.length)}\n\n${table}\n\n${text.slice(to)}`;
}

const targets = [
  ['README.md', 'packages', buildTable],
  ['docs/plugins.md', 'plugins', buildPluginTable],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  // Prettier richtet Tabellen aus; verglichen wird ohne Leerraum.
  const squash = (s) => s.replace(/[ \t]+/g, ' ').replace(/-{3,}/g, '---');
  let stale = false;
  for (const [file, name, build] of targets) {
    const path = new URL(file, root);
    const current = await readFile(path, 'utf8');
    const next = replaceBlock(current, await build(), name);
    if (!process.argv.includes('--check')) await writeFile(path, next);
    else if (squash(current) !== squash(next)) {
      console.error(`${file}: Tabelle veraltet, pnpm sync:readme ausführen`);
      stale = true;
    }
  }
  if (stale) process.exit(1);
}
