import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assessOffline,
  createCapabilityRegistry,
  parsePluginManifest,
} from '../packages/sdk/src/index.js';

const base = {
  id: 'demo',
  sdkVersion: '^1.0.0',
  browser: './browser',
  server: './server',
  kind: 'connector',
  provides: ['status'],
  egress: 'none',
};

describe('Plugin-Manifest', () => {
  it('akzeptiert ein vollständiges Manifest', () => {
    expect(parsePluginManifest(base, 'demo-plugin')).toEqual(base);
  });

  it.each([
    ['kind', { ...base, kind: undefined }, 'cspPlugin.kind'],
    ['kind unbekannt', { ...base, kind: 'widget' }, 'cspPlugin.kind'],
    ['provides', { ...base, provides: undefined }, 'cspPlugin.provides'],
    [
      'provides doppelt',
      { ...base, provides: ['status', 'status'] },
      'cspPlugin.provides',
    ],
    [
      'provides Format',
      { ...base, provides: ['Status!'] },
      'cspPlugin.provides.0',
    ],
    ['egress', { ...base, egress: undefined }, 'cspPlugin.egress'],
    ['egress unbekannt', { ...base, egress: 'maybe' }, 'cspPlugin.egress'],
    ['Zusatzfeld', { ...base, extra: true }, 'cspPlugin'],
  ])('lehnt ab: %s', (_label, manifest, path) => {
    expect(() => parsePluginManifest(manifest, 'demo-plugin')).toThrow(
      new RegExp(`demo-plugin: invalid ${path.replace('.', '\\.')}`),
    );
  });

  it('jedes Paket des Monorepos hat ein gültiges Manifest', () => {
    for (const dir of readdirSync('packages')) {
      const pkg = JSON.parse(
        readFileSync(`packages/${dir}/package.json`, 'utf8'),
      );
      if (pkg.cspPlugin)
        expect(() =>
          parsePluginManifest(pkg.cspPlugin, pkg.name),
        ).not.toThrow();
    }
  });
});

describe('Offline-Bewertung', () => {
  it('sperrt externe Dienste und markiert Betreiberziele zur Prüfung', () => {
    const report = assessOffline([
      { name: 'a', manifest: { egress: 'none' } },
      { name: 'b', manifest: { egress: 'operator' } },
      { name: 'c', manifest: { egress: 'external' } },
    ]);
    expect(report).toEqual({ blocked: ['c'], review: ['b'] });
  });
});

describe('createCapabilityRegistry', () => {
  it('returns what was provided and undefined otherwise', async () => {
    const registry = createCapabilityRegistry();
    expect(registry.get('duty')).toBeUndefined();
    registry.provide('duty', async () => ['a']);
    expect(await registry.get('duty')!()).toEqual(['a']);
  });

  it('rejects a second provider of the same capability', () => {
    const registry = createCapabilityRegistry();
    registry.provide('duty', async () => []);
    expect(() => registry.provide('duty', async () => [])).toThrow(
      'Capability already provided: duty',
    );
  });
});
