import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import {
  buildPluginTable,
  buildTable,
  replaceBlock,
} from '../scripts/sync-readme-packages.mjs';

test('jedes Paket hat eine Beschreibung', () => {
  for (const dir of readdirSync('packages')) {
    const pkg = JSON.parse(
      readFileSync(`packages/${dir}/package.json`, 'utf8'),
    );
    assert.ok(pkg.description?.trim(), `${pkg.name}: description fehlt`);
  }
});

test('Tabelle nennt alle Pakete, Kernpakete zuerst', async () => {
  const table = await buildTable();
  const dirs = readdirSync('packages');
  assert.equal(table.split('\n').length, dirs.length + 2);
  const names = table
    .split('\n')
    .slice(2)
    .map((l) => l.split('|')[1].trim());
  assert.deepEqual(names.slice(0, 3), [
    '`@kieksme/csp-sdk`',
    '`@kieksme/csp-core`',
    '`@kieksme/csp-cli`',
  ]);
});

test('replaceBlock ersetzt nur zwischen den Markern', () => {
  const out = replaceBlock(
    'a\n<!-- packages:start -->\nalt\n<!-- packages:end -->\nb',
    'neu',
    'packages',
  );
  assert.equal(
    out,
    'a\n<!-- packages:start -->\n\nneu\n\n<!-- packages:end -->\nb',
  );
  assert.throws(() => replaceBlock('ohne Marker', 'x'), /Marker/);
});

test('Plugin-Tabelle nennt jedes Plugin mit Art und Außenkommunikation', async () => {
  const table = await buildPluginTable();
  const plugins = readdirSync('packages').filter(
    (dir) =>
      JSON.parse(readFileSync(`packages/${dir}/package.json`, 'utf8'))
        .cspPlugin,
  );
  assert.equal(table.split('\n').length, plugins.length + 2);
  assert.match(table, /\| `signl4` \| `connector` \|.*\| externer Dienst \|/);
  assert.match(table, /\| `contact` \| `content` \|.*\| keine \|/);
});
