import { SDK_VERSION } from '../packages/sdk/src/index.js';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import {
  adminEntries,
  generateAdminModules,
  isAdminPackage,
} from '../packages/cli/src/admin.js';
import {
  generateRegistry,
  managePlugin,
  offlineReport,
  writeRegistry,
} from '../packages/cli/src/index.js';
it('installs, registers and removes an external plugin, updating package and lock', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'csp-cli-test-'));
  const pkg = join(cwd, 'package.json');
  await writeFile(pkg, JSON.stringify({ dependencies: {} }));
  await writeFile(join(cwd, 'portal.plugins.json'), '[]');
  const runner = async (args: string[]) => {
    const value = JSON.parse(await readFile(pkg, 'utf8'));
    if (args[0] === 'add') {
      value.dependencies['fixture-plugin'] = 'file:fixture.tgz';
      await mkdir(join(cwd, 'node_modules/fixture-plugin'), {
        recursive: true,
      });
      await writeFile(
        join(cwd, 'node_modules/fixture-plugin/package.json'),
        JSON.stringify({
          cspPlugin: {
            id: 'fixture',
            sdkVersion: `^${SDK_VERSION}`,
            browser: './browser',
            server: './server',
            kind: 'connector',
            provides: [],
            egress: 'none',
          },
        }),
      );
    }
    if (args[0] === 'remove') delete value.dependencies['fixture-plugin'];
    await writeFile(pkg, JSON.stringify(value));
    await writeFile(join(cwd, 'pnpm-lock.yaml'), JSON.stringify(value));
  };
  try {
    expect(await managePlugin('add', './fixture.tgz', cwd, runner)).toEqual([
      'fixture-plugin',
    ]);
    expect(await readFile(join(cwd, 'portal.browser.ts'), 'utf8')).toContain(
      'fixture-plugin/browser',
    );
    expect(await managePlugin('list', undefined, cwd, runner)).toEqual([
      'fixture-plugin',
    ]);
    expect(await managePlugin('remove', 'fixture-plugin', cwd, runner)).toEqual(
      [],
    );
    expect(await readFile(join(cwd, 'portal.server.ts'), 'utf8')).not.toContain(
      'fixture-plugin',
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
it('rolls back package, lock and registry when compatibility validation fails', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'csp-cli-rollback-'));
  const pkg = join(cwd, 'package.json');
  await writeFile(pkg, '{"dependencies":{}}');
  await writeFile(join(cwd, 'portal.plugins.json'), '[]');
  await writeFile(join(cwd, 'pnpm-lock.yaml'), 'original');
  const runner = async (args: string[]) => {
    if (args[0] === 'add') {
      await writeFile(pkg, '{"dependencies":{"bad-plugin":"1.0.0"}}');
      await mkdir(join(cwd, 'node_modules/bad-plugin'), { recursive: true });
      await writeFile(
        join(cwd, 'node_modules/bad-plugin/package.json'),
        JSON.stringify({
          cspPlugin: {
            id: 'bad',
            sdkVersion: '^99.0.0',
            browser: './browser',
            server: './server',
            kind: 'connector',
            provides: [],
            egress: 'none',
          },
        }),
      );
    }
  };
  try {
    await expect(
      managePlugin('add', 'bad-plugin', cwd, runner),
    ).rejects.toThrow('needs SDK');
    expect(await readFile(pkg, 'utf8')).toBe('{"dependencies":{}}');
    expect(await readFile(join(cwd, 'pnpm-lock.yaml'), 'utf8')).toBe(
      'original',
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
it('updates a profile without generating customer entrypoints and rolls it back on invalid plugins', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'csp-profile-cli-'));
  const profile = JSON.stringify({
    schemaVersion: 1,
    id: 'test',
    branding: { name: 'Test' },
    contact: { phone: '+49123' },
    contentFile: 'content.json',
    plugins: [],
  });
  await writeFile(join(cwd, 'portal.config.json'), profile);
  await writeFile(join(cwd, 'package.json'), '{"dependencies":{}}');
  const runner = async (args: string[]) => {
    if (args[0] !== 'add') return;
    const bad = args[2] === 'bad-plugin';
    const name = bad ? 'bad-plugin' : 'fixture-plugin';
    await writeFile(
      join(cwd, 'package.json'),
      JSON.stringify({
        dependencies: {
          ...JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'))
            .dependencies,
          [name]: '1.0.0',
        },
      }),
    );
    await mkdir(join(cwd, 'node_modules', name), { recursive: true });
    await writeFile(
      join(cwd, 'node_modules', name, 'package.json'),
      JSON.stringify({
        exports: { './browser': './browser.js', './server': './server.js' },
        cspPlugin: {
          id: bad ? 'bad' : 'fixture',
          sdkVersion: bad ? '^99.0.0' : `^${SDK_VERSION}`,
          browser: './browser',
          server: './server',
          kind: 'connector',
          provides: [],
          egress: 'none',
        },
      }),
    );
  };
  try {
    expect(await managePlugin('add', 'fixture-plugin', cwd, runner)).toEqual([
      'fixture-plugin',
    ]);
    expect(
      JSON.parse(await readFile(join(cwd, 'portal.config.json'), 'utf8'))
        .branding.name,
    ).toBe('Test');
    await expect(readFile(join(cwd, 'portal.browser.ts'))).rejects.toThrow(
      'ENOENT',
    );
    const before = await readFile(join(cwd, 'portal.config.json'), 'utf8');
    await expect(
      managePlugin('add', 'bad-plugin', cwd, runner),
    ).rejects.toThrow('needs SDK');
    expect(await readFile(join(cwd, 'portal.config.json'), 'utf8')).toBe(
      before,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
it('accepts cspPlugin.admin "./admin" with a matching export and keeps it out of the registries', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'csp-cli-admin-'));
  const output = join(cwd, 'generated');
  const install = async (cspPlugin: object, exports: object) => {
    await writeFile(
      join(cwd, 'package.json'),
      JSON.stringify({ dependencies: { 'admin-plugin': '1.0.0' } }),
    );
    await mkdir(join(cwd, 'node_modules/admin-plugin'), { recursive: true });
    await writeFile(
      join(cwd, 'node_modules/admin-plugin/package.json'),
      JSON.stringify({
        exports: { './browser': './b.js', './server': './s.js', ...exports },
        cspPlugin: {
          id: 'adminish',
          sdkVersion: `^${SDK_VERSION}`,
          browser: './browser',
          server: './server',
          kind: 'connector',
          provides: [],
          egress: 'none',
          ...cspPlugin,
        },
      }),
    );
  };
  try {
    await install({ admin: './admin' }, { './admin': './a.js' });
    await generateRegistry(cwd, ['admin-plugin'], output);
    for (const side of ['browser', 'server'])
      expect(
        await readFile(join(output, `portal.${side}.ts`), 'utf8'),
      ).not.toMatch(/\/admin['"]/);
    await install({ admin: './other' }, { './admin': './a.js' });
    await expect(generateRegistry(cwd, ['admin-plugin'])).rejects.toThrow(
      'cspPlugin.admin',
    );
    await install({ admin: './admin' }, {});
    await expect(generateRegistry(cwd, ['admin-plugin'])).rejects.toThrow(
      'cspPlugin.admin',
    );
    await install({}, {});
    await generateRegistry(cwd, ['admin-plugin']);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
it('passes optionalRequires from the manifest to plugin validation', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'csp-cli-optional-'));
  try {
    await writeFile(
      join(cwd, 'package.json'),
      JSON.stringify({ dependencies: { 'optional-plugin': '1.0.0' } }),
    );
    await mkdir(join(cwd, 'node_modules/optional-plugin'), { recursive: true });
    const install = (optionalRequires: unknown) =>
      writeFile(
        join(cwd, 'node_modules/optional-plugin/package.json'),
        JSON.stringify({
          exports: { './browser': './b.js', './server': './s.js' },
          cspPlugin: {
            id: 'optional',
            sdkVersion: `^${SDK_VERSION}`,
            browser: './browser',
            server: './server',
            kind: 'connector',
            provides: [],
            egress: 'none',
            optionalRequires,
          },
        }),
      );
    await install(['admin']);
    await generateRegistry(cwd, ['optional-plugin']);
    await install('admin');
    await expect(generateRegistry(cwd, ['optional-plugin'])).rejects.toThrow(
      'optionalRequires',
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

const ADMIN = '@kieksme/csp-plugin-admin';
const EXAMPLE = '@acme/csp-plugin-admin-example';
const WITH_ADMIN = 'with-admin';
const PLAIN = 'plain';

let cwd: string;
beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'csp-cli-admin-entries-'));
});
afterEach(() => rm(cwd, { recursive: true, force: true }));

/** Installs a fixture package that exports `./browser` and `./server`. */
async function install(name: string, id: string, extra: object = {}) {
  const exports = {
    './browser': './b.js',
    './server': './s.js',
    ...('admin' in extra ? { './admin': './a.js' } : {}),
  };
  await mkdir(join(cwd, 'node_modules', name), { recursive: true });
  await writeFile(
    join(cwd, 'node_modules', name, 'package.json'),
    JSON.stringify({
      exports,
      cspPlugin: {
        id,
        sdkVersion: `^${SDK_VERSION}`,
        browser: './browser',
        server: './server',
        kind: 'connector',
        provides: [],
        egress: 'none',
        ...extra,
      },
    }),
  );
}
async function installAll() {
  await install(ADMIN, 'admin');
  await install(EXAMPLE, 'admin-example');
  await install(WITH_ADMIN, 'with-admin', { admin: './admin' });
  await install(PLAIN, 'plain');
  await writeFile(
    join(cwd, 'package.json'),
    JSON.stringify({
      dependencies: Object.fromEntries(
        [ADMIN, EXAMPLE, WITH_ADMIN, PLAIN].map((name) => [name, '1.0.0']),
      ),
    }),
  );
}

describe('adminEntries', () => {
  it('finds the admin parts in plugin order', async () => {
    await installAll();
    expect(
      await adminEntries(cwd, [PLAIN, WITH_ADMIN, ADMIN, EXAMPLE]),
    ).toEqual([
      { name: WITH_ADMIN, specifier: `${WITH_ADMIN}/admin` },
      { name: EXAMPLE, specifier: `${EXAMPLE}/browser` },
    ]);
    expect(await adminEntries(cwd, [EXAMPLE, ADMIN, WITH_ADMIN])).toEqual([
      { name: EXAMPLE, specifier: `${EXAMPLE}/browser` },
      { name: WITH_ADMIN, specifier: `${WITH_ADMIN}/admin` },
    ]);
  });

  it('contributes nothing for the admin plugin itself or plugins without an admin part', async () => {
    await installAll();
    expect(await adminEntries(cwd, [ADMIN, PLAIN])).toEqual([]);
  });

  it('is empty without the plugin admin', async () => {
    await installAll();
    expect(await adminEntries(cwd, [PLAIN, WITH_ADMIN, EXAMPLE])).toEqual([]);
  });

  it('recognises admin packages by name only', () => {
    expect(isAdminPackage('@kieksme/csp-plugin-admin-example')).toBe(true);
    expect(isAdminPackage('csp-plugin-admin-x')).toBe(true);
    expect(isAdminPackage('@kieksme/csp-plugin-admin')).toBe(false);
    expect(isAdminPackage('@kieksme/csp-plugin-kuma')).toBe(false);
  });
});

describe('generateAdminModules', () => {
  it('writes one lazy loader per entry and quotes the specifiers', () => {
    const source = generateAdminModules([
      { name: 'a', specifier: 'a/browser' },
      { name: 'b"c', specifier: 'b"c/admin' },
    ]);
    expect(source).toContain('export default [');
    expect(source).toContain('{ name: "a", load: () => import("a/browser") }');
    expect(source).toContain(
      '{ name: "b\\"c", load: () => import("b\\"c/admin") }',
    );
  });

  it('decides on its input only', () => {
    expect(generateAdminModules([])).toBe(
      '// Generated by csp.\nexport default [\n];\n',
    );
  });
});

describe('registries', () => {
  it('keeps csp-plugin-admin-* out of portal.browser.ts but not out of portal.server.ts', async () => {
    await installAll();
    const output = join(cwd, 'generated');
    await generateRegistry(cwd, [ADMIN, EXAMPLE, PLAIN], output);
    const browser = await readFile(join(output, 'portal.browser.ts'), 'utf8');
    const server = await readFile(join(output, 'portal.server.ts'), 'utf8');
    expect(browser).not.toContain(EXAMPLE);
    expect(browser).toContain(`${ADMIN}/browser`);
    expect(browser).toContain(`${PLAIN}/browser`);
    expect(browser).toContain('export default [plugin0, plugin1];');
    expect(server).toContain(`${EXAMPLE}/server`);
    expect(server).not.toMatch(/\/admin['"]/);
  });

  it('does the same for the legacy registry files', async () => {
    await installAll();
    await writeRegistry(cwd, [ADMIN, EXAMPLE]);
    const browser = await readFile(join(cwd, 'portal.browser.ts'), 'utf8');
    expect(browser).not.toContain(EXAMPLE);
    expect(await readFile(join(cwd, 'portal.server.ts'), 'utf8')).toContain(
      `${EXAMPLE}/server`,
    );
  });
});

describe('offlineReport', () => {
  it('trennt externe Dienste von Betreiberzielen anhand der Manifeste', async () => {
    await installAll();
    for (const [name, egress] of [
      ['cloud-plugin', 'external'],
      ['own-plugin', 'operator'],
    ] as const) {
      await mkdir(join(cwd, 'node_modules', name), { recursive: true });
      await writeFile(
        join(cwd, 'node_modules', name, 'package.json'),
        JSON.stringify({
          exports: {},
          cspPlugin: {
            id: name,
            sdkVersion: `^${SDK_VERSION}`,
            browser: './browser',
            server: './server',
            kind: 'connector',
            provides: [],
            egress,
          },
        }),
      );
    }
    expect(
      await offlineReport(cwd, [PLAIN, 'cloud-plugin', 'own-plugin']),
    ).toEqual({ blocked: ['cloud-plugin'], review: ['own-plugin'] });
  });
});
