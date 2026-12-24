// Erzeugt die Paketliste der README aus den package.json der Pakete.
// `node scripts/sync-readme-packages.mjs` schreibt, `--check` prüft nur.
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const START = '<!-- packages:start -->';
const END = '<!-- packages:end -->';
const FIRST = ['sdk', 'core', 'cli'];

export async function buildTable() {
  const rows = [];
  for (const dir of await readdir(new URL('packages/', root))) {
    const pkg = JSON.parse(
      await readFile(new URL(`packages/${dir}/package.json`, root), 'utf8'),
    );
    if (!pkg.description) throw new Error(`${pkg.name}: description fehlt`);
    rows.push({
      dir,
      name: pkg.name,
      id: pkg.cspPlugin?.id ?? '',
      description: pkg.description,
    });
  }
  const rank = (dir) =>
    FIRST.includes(dir) ? FIRST.indexOf(dir) : FIRST.length;
  rows.sort((a, b) => rank(a.dir) - rank(b.dir) || a.dir.localeCompare(b.dir));
  return [
    '| Paket | Plugin-ID | Aufgabe |',
    '| --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| \`${r.name}\` | ${r.id ? `\`${r.id}\`` : ''} | ${r.description} |`,
    ),
  ].join('\n');
}

export function replaceBlock(readme, table) {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < start)
    throw new Error(`README: Marker ${START} und ${END} fehlen`);
  return `${readme.slice(0, start + START.length)}\n\n${table}\n\n${readme.slice(end)}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const path = new URL('README.md', root);
  const current = await readFile(path, 'utf8');
  const next = replaceBlock(current, await buildTable());
  if (process.argv.includes('--check')) {
    // Prettier richtet Tabellen aus; verglichen wird ohne Leerraum.
    const squash = (s) => s.replace(/[ \t]+/g, ' ').replace(/-{3,}/g, '---');
    if (squash(current) !== squash(next)) {
      console.error('README-Paketliste veraltet: pnpm sync:readme ausführen');
      process.exit(1);
    }
  } else await writeFile(path, next);
}
