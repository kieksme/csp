import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const config = read('release-please-config.json');
const manifest = read('.release-please-manifest.json');
const tracked = new Set(
  config.packages['.']['extra-files']
    .filter((f) => f.jsonpath === '$.version')
    .map((f) => f.path),
);

test('Manifest und Root-Version stimmen überein', () => {
  assert.equal(manifest['.'], read('package.json').version);
});

test('jedes Workspace-Paket wird von Release Please versioniert', () => {
  for (const dir of readdirSync('packages')) {
    assert.ok(
      tracked.has(`packages/${dir}/package.json`),
      `packages/${dir} fehlt in extra-files`,
    );
  }
});

test('versionierte Pakete tragen die Manifest-Version', () => {
  for (const path of tracked) {
    assert.equal(read(path).version, manifest['.'], path);
  }
});
