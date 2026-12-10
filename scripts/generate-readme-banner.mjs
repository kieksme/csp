// Renders the README header banner as light/dark SVGs; also a template for other CSP repos:
// node scripts/generate-readme-banner.mjs --title "CSP Brand" --subtitle "Website & Brand" --out assets
// Colours come from packages/core/src/style.css. Titles up to ~30 and subtitles up to ~70 characters fit without wrapping.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaults = {
  title: 'Customer Service Portal',
  subtitle: 'Gemeinsame Produktbasis, viele eigenständige Kundeninstanzen',
};
const themes = {
  light: {
    paper: '#f6f7f2',
    line: '#dbe1d9',
    ink: '#172b26',
    muted: '#5c6c64',
    accent: '#c4e98f',
  },
  dark: {
    paper: '#111d19',
    line: '#33483b',
    ink: '#e4ebe3',
    muted: '#a8b9ae',
    accent: '#c4e98f',
  },
};
const fontFamily = "Manrope, 'Segoe UI', system-ui, -apple-system, sans-serif";

const escapeXml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

export function renderBanner({ title, subtitle, theme }) {
  const colors = themes[theme];
  if (!colors) throw new Error(`Unknown theme: ${theme}`);
  const safeTitle = escapeXml(title);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 320" width="1280" height="320" role="img" aria-label="${safeTitle}">
  <title>${safeTitle}</title>
  <rect width="1280" height="320" fill="${colors.paper}"/>
  <rect x="1" y="1" width="1278" height="318" fill="none" stroke="${colors.line}" stroke-width="2"/>
  <text x="96" y="156" font-family="${fontFamily}" font-size="64" font-weight="800" fill="${colors.ink}">${safeTitle}</text>
  <rect x="96" y="184" width="128" height="10" rx="5" fill="${colors.accent}"/>
  <text x="96" y="248" font-family="${fontFamily}" font-size="28" font-weight="600" fill="${colors.muted}">${escapeXml(subtitle)}</text>
</svg>
`;
}

function parseArgs(argv) {
  const options = { ...defaults, out: 'assets' };
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const key = flag.startsWith('--') ? flag.slice(2) : '';
    if (!['title', 'subtitle', 'out'].includes(key))
      throw new Error(`Unknown option: ${flag}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--'))
      throw new Error(`Missing value for ${flag}`);
    options[key] = value;
  }
  return options;
}

async function main() {
  const { title, subtitle, out } = parseArgs(process.argv.slice(2));
  // Relative --out paths resolve against the repo root; absolute paths are used as is.
  const target = resolve(fileURLToPath(new URL('../', import.meta.url)), out);
  await mkdir(target, { recursive: true });
  for (const theme of Object.keys(themes)) {
    await writeFile(
      resolve(target, `readme-banner-${theme}.svg`),
      renderBanner({ title, subtitle, theme }),
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
