import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error The script is plain ESM without type declarations.
import { renderBanner } from '../scripts/generate-readme-banner.mjs';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const defaults = {
  title: 'Customer Service Portal',
  subtitle: 'Gemeinsame Produktbasis, viele eigenständige Kundeninstanzen',
};
const files = {
  light: 'assets/readme-banner-light.svg',
  dark: 'assets/readme-banner-dark.svg',
} as const;

describe('renderBanner', () => {
  it('is deterministic and escapes special characters', () => {
    const input = { title: 'A & B <x>', subtitle: `"q" 'r'`, theme: 'light' };
    const svg = renderBanner(input);
    expect(renderBanner(input)).toBe(svg);
    expect(svg).toContain('A &amp; B &lt;x&gt;');
    expect(svg).toContain('&quot;q&quot; &apos;r&apos;');
    expect(svg).not.toContain('<x>');
  });

  it('uses the design tokens of each theme', () => {
    const light = renderBanner({ ...defaults, theme: 'light' });
    const dark = renderBanner({ ...defaults, theme: 'dark' });
    expect(light).not.toBe(dark);
    for (const hex of ['#f6f7f2', '#172b26']) expect(light).toContain(hex);
    for (const hex of ['#111d19', '#e4ebe3']) expect(dark).toContain(hex);
    expect(dark).not.toContain('#f6f7f2');
  });
});

describe('checked-in banners', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`${theme} matches the script output and stays self-contained`, () => {
      const svg = read(files[theme]);
      expect(svg).toBe(renderBanner({ ...defaults, theme }));
      const urls = svg.match(/https?:\/\/[^"'\s<)]+/g) ?? [];
      expect(
        urls.filter((url) => url !== 'http://www.w3.org/2000/svg'),
      ).toEqual([]);
      for (const forbidden of ['<script', '<image', '@import'])
        expect(svg).not.toContain(forbidden);
    });
  }
});

describe('README header', () => {
  const readme = read('README.md');

  it('starts with a picture element referencing both banners', () => {
    expect(readme.trim().startsWith('<picture>')).toBe(true);
    expect(readme).toContain('srcset="assets/readme-banner-dark.svg"');
    expect(readme).toContain('src="assets/readme-banner-light.svg"');
    expect(readme).toMatch(/<img [^>]*alt="[^"]+"/);
    for (const path of Object.values(files))
      expect(existsSync(new URL(`../${path}`, import.meta.url))).toBe(true);
  });

  it('places the picture before the heading and the build badge', () => {
    const picture = readme.indexOf('<picture>');
    const heading = readme.indexOf('# Customer Service Portal');
    expect(picture).toBeGreaterThanOrEqual(0);
    expect(picture).toBeLessThan(heading);
    expect(heading).toBeLessThan(readme.indexOf('[![Build-Status]'));
  });
});
