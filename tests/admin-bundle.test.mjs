// Run after `pnpm build` (`pnpm test:bundle`): the public bundles of the
// instances must not contain admin code. Vitest runs before the build, so this
// is a Node test that reads the build output.
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_BUNDLES = [
  'apps/demo/dist',
  'apps/northstar/dist',
  'templates/customer/dist',
];
const SPA = 'packages/plugin-admin/dist/spa';
// The admin API path, the admin message keys, the marker of the SPA
// (`spa/src/main.tsx`), one marker per test module (tests/fixtures/admin-modules)
// and the message keys of the Kuma admin part.
const MARKERS = [
  '/admin/api/v1',
  'admin.ui.',
  'csp-admin-spa',
  'csp-admin-fixture-browser',
  'csp-admin-fixture-part',
  'csp-admin-fixture-unconfigured',
  'csp-admin-fixture-broken',
  'kuma.admin.',
  'admin-chats.heading',
];
const EXTENSIONS = /\.(js|css|html|map)$/;

/** Relative paths of all files below `dir`. */
async function files(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...(await files(path)));
    else if (entry.isFile()) result.push(path);
  }
  return result;
}

/** Markers found per scanned file below `dir`; fails when the build output is missing. */
async function scan(dir) {
  let all;
  try {
    all = await files(dir);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    assert.fail(
      `${relative(root, dir)} fehlt: zuerst \`pnpm build\` ausführen`,
    );
  }
  const found = [];
  for (const path of all.filter((file) => EXTENSIONS.test(file))) {
    const text = await readFile(path, 'utf8');
    for (const marker of MARKERS)
      if (text.includes(marker))
        found.push(`${relative(root, path)}: ${marker}`);
  }
  return found;
}

describe('public bundles carry no admin code', () => {
  for (const bundle of PUBLIC_BUNDLES)
    it(bundle, async () => {
      assert.deepEqual(await scan(join(root, bundle)), []);
    });

  it('apps/demo/dist holds no spa/ or admin/ directory', async () => {
    const dist = join(root, 'apps/demo/dist');
    const paths = (await files(dist)).map((file) => relative(dist, file));
    assert.deepEqual(
      paths.filter((file) => /^(spa|admin)\//.test(file)),
      [],
    );
  });

  it('the public admin stub is free of markers and part of the demo registry', async () => {
    const stub = await readFile(
      join(root, 'packages/plugin-admin/dist/browser.js'),
      'utf8',
    );
    for (const marker of MARKERS) assert.ok(!stub.includes(marker), marker);
    assert.match(
      await readFile(join(root, 'apps/demo/portal.browser.ts'), 'utf8'),
      /@kieksme\/csp-plugin-admin\/browser/,
    );
  });
});

describe('the scanner does not run empty', () => {
  it('finds the markers in the admin SPA build', async () => {
    const found = (await scan(join(root, SPA))).join('\n');
    for (const marker of ['/admin/api/v1', 'admin.ui.', 'csp-admin-spa'])
      assert.ok(found.includes(marker), marker);
  });

  it('finds chats in the instance admin build', async () => {
    const found = (await scan(join(root, 'apps/demo/dist-api/admin'))).join(
      '\n',
    );
    assert.ok(found.includes('admin-chats.heading'));
  });

  it('finds an injected marker in a temporary directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'csp-bundle-'));
    try {
      await mkdir(join(dir, 'assets'));
      await writeFile(join(dir, 'assets', 'index.js'), 'const a = 1;');
      assert.deepEqual(await scan(dir), []);
      await writeFile(
        join(dir, 'assets', 'leak.js'),
        'fetch("/admin/api/v1/me");',
      );
      const found = await scan(dir);
      assert.equal(found.length, 1);
      assert.match(found[0], /leak\.js: \/admin\/api\/v1$/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails for a missing build output', async () => {
    await assert.rejects(scan(join(root, 'apps/none/dist')), /pnpm build/);
  });
});
