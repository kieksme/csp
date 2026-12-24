import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
  mkdir,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { stringify } from 'yaml';
const root = process.cwd();
const { version: sdkVersion } = JSON.parse(
  await readFile(join(root, 'packages/sdk/package.json'), 'utf8'),
);
const temp = await mkdtemp(join(tmpdir(), 'csp-packed-'));
async function run(
  cmd: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  return new Promise<string>((ok, fail) => {
    const child = spawn(cmd, args, { cwd, env, shell: false });
    let output = '';
    child.stdout.on('data', (x) => (output += x));
    child.stderr.on('data', (x) => (output += x));
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
    }, 180000);
    child.once('error', fail);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      code === 0
        ? ok(output)
        : fail(
            new Error(`${cmd} ${args.join(' ')} failed (${code}):\n${output}`),
          );
    });
  });
}
try {
  const archives = join(temp, 'archives');
  await mkdir(archives);
  const overrides: Record<string, string> = {};
  for (const directory of await readdir(join(root, 'packages'))) {
    if (
      directory === 'cli' ||
      directory === 'core' ||
      directory === 'sdk' ||
      directory === 'support' ||
      directory.startsWith('plugin-')
    ) {
      const cwd = join(root, 'packages', directory);
      const pkg = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
      await run('pnpm', ['pack', '--pack-destination', archives], cwd);
      const archive = (await readdir(archives)).find(
        (file) =>
          file ===
          pkg.name.replace('@', '').replace('/', '-') +
            '-' +
            pkg.version +
            '.tgz',
      );
      assert(archive, `Missing tarball: ${pkg.name}`);
      // A tarball that still contains `workspace:` ranges cannot be installed from npm
      // (happens when it is published with `npm publish` instead of `pnpm publish`).
      const packed = await run(
        'tar',
        ['-xzOf', join(archives, archive), 'package/package.json'],
        cwd,
      );
      assert(
        !packed.includes('workspace:'),
        `Packed manifest of ${pkg.name} contains a workspace: range`,
      );
      overrides[pkg.name] = 'file:' + join(archives, archive);
    }
  }
  const customer = join(temp, 'customer');
  await run(
    'node',
    [join(root, 'packages/cli/dist/index.js'), 'init', customer],
    temp,
  );
  const pkgPath = join(customer, 'package.json');
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  await writeFile(
    join(customer, 'pnpm-workspace.yaml'),
    stringify({
      overrides,
      allowBuilds: { esbuild: true, sharp: false, protobufjs: false },
    }),
  );
  pkg.devDependencies['@kieksme/csp-cli'] = overrides['@kieksme/csp-cli'];
  await writeFile(pkgPath, JSON.stringify(pkg, null, 2));
  await writeFile(
    join(customer, '.env'),
    'CSP_DEMO=true\nCSP_NAME=Packed Customer\nCSP_CONTACT_PHONE=+49000\nCSP_API_URL=http://localhost:3999\nCSP_ALLOWED_ORIGINS=http://localhost:4173\nCSP_CHAT_OPENAI_API_KEY=sentinel-not-for-browser\nCSP_SIGNL4_API_KEY=sentinel-not-for-browser\nCSP_DATADOG_API_KEY=sentinel-not-for-browser\nCSP_DATADOG_APP_KEY=sentinel-not-for-browser\n',
  );
  await run('pnpm', ['install'], customer);
  await run('pnpm', ['exec', 'csp', 'validate'], customer);
  for (const entry of ['main.tsx', 'server.ts', 'vite.config.ts', 'Dockerfile'])
    assert(
      !(await readdir(customer)).includes(entry),
      'Customer entrypoint still copied',
    );
  await run('pnpm', ['build'], customer);
  const assets = await readdir(join(customer, 'dist/assets'));
  for (const asset of assets.filter((a) => /\.(js|css)$/.test(a)))
    assert(
      !(await readFile(join(customer, 'dist/assets', asset), 'utf8')).includes(
        'sentinel-not-for-browser',
      ),
      'Secret leaked into browser bundle',
    );
  const profilePath = join(customer, 'portal.config.json');
  const profile = JSON.parse(await readFile(profilePath, 'utf8'));
  profile.public.basePath = '/pilot/';
  profile.branding.logoFile = 'public/logo.svg';
  profile.branding.iconFile = 'public/logo.svg';
  profile.avatarsFile = 'avatars.json';
  await mkdir(join(customer, 'public'), { recursive: true });
  await writeFile(
    join(customer, 'public/logo.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#176b58"/></svg>',
  );
  await writeFile(join(customer, 'public/unused.eps'), 'unused print source');
  await writeFile(
    join(customer, 'avatars.json'),
    JSON.stringify({
      ids: { 'demo-lena': 'public/logo.svg' },
      names: { 'Lena Demo': 'public/logo.svg' },
    }),
  );
  await writeFile(profilePath, JSON.stringify(profile, null, 2));
  await run('pnpm', ['build'], customer);
  const manifest = JSON.parse(
    await readFile(join(customer, 'dist/manifest.webmanifest'), 'utf8'),
  );
  assert.equal(manifest.scope, '/pilot/');
  assert.match(
    await readFile(join(customer, 'dist/index.html'), 'utf8'),
    /<meta name="robots" content="noindex, nofollow">/,
  );
  assert.equal(
    await readFile(join(customer, 'dist/robots.txt'), 'utf8'),
    'User-agent: *\nDisallow: /\n',
  );
  assert.match(
    await readFile(join(customer, 'dist/_headers'), 'utf8'),
    /X-Robots-Tag: noindex, nofollow/,
  );
  assert(
    (await readFile(join(customer, 'dist/sw.js'), 'utf8')).includes('/pilot/'),
  );
  assert(
    (await readFile(join(customer, 'dist/index.html'), 'utf8')).includes(
      '/pilot/assets/',
    ),
  );
  assert(
    (await readdir(join(customer, 'dist/assets'))).some((x) =>
      x.endsWith('-logo.svg'),
    ),
  );
  assert(
    !(await readdir(join(customer, 'dist/assets'))).some((x) =>
      x.endsWith('.eps'),
    ),
  );
  const cli = join(customer, 'node_modules/@kieksme/csp-cli/dist/index.js');
  // Install the invisible analytics plugin from its actual packed artifact.
  await run(
    'node',
    [cli, 'plugin', 'add', overrides['@kieksme/csp-plugin-swetrix']],
    customer,
  );
  const analyticsProfile = JSON.parse(await readFile(profilePath, 'utf8'));
  analyticsProfile.analytics = {
    swetrix: {
      projectId: 'packedtest',
      apiUrl: 'https://analytics.example.org/log',
      variant: 'packed',
    },
  };
  await writeFile(profilePath, JSON.stringify(analyticsProfile, null, 2));
  await run('pnpm', ['build'], customer);
  assert(
    (
      await readFile(join(customer, 'dist-api/portal.config.json'), 'utf8')
    ).includes('packedtest'),
  );
  // A third-party plugin has no workspace imports; installation is a real pnpm transaction.
  const fixture = join(temp, 'fixture');
  await mkdir(fixture);
  await writeFile(
    join(fixture, 'package.json'),
    JSON.stringify({
      name: 'csp-smoke-external-plugin',
      version: '1.0.0',
      type: 'module',
      exports: { './browser': './browser.js', './server': './server.js' },
      cspPlugin: {
        id: 'external',
        sdkVersion: `^${sdkVersion}`,
        browser: './browser',
        server: './server',
        kind: 'connector',
        provides: [],
        egress: 'none',
      },
      dependencies: { '@kieksme/csp-sdk': sdkVersion },
    }),
  );
  await writeFile(
    join(fixture, 'browser.js'),
    `import React from 'react'; export default {id:'external',sdkVersion:'^${sdkVersion}',sections:[{id:'external',title:'External plugin',label:'External',order:90,component:()=>React.createElement('p',null,'External fixture')}]};`,
  );
  await writeFile(
    join(fixture, 'server.js'),
    `import {z} from 'zod'; export default {id:'external',sdkVersion:'^${sdkVersion}',configSchema:z.object({}),setup(ctx){ctx.app.get('/api/v1/external',async()=>({external:true}));}};`,
  );
  const fixturePkg = JSON.parse(
    await readFile(join(fixture, 'package.json'), 'utf8'),
  );
  fixturePkg.dependencies.zod = '^3.25.76';
  fixturePkg.peerDependencies = { react: '^19.0.0' };
  await writeFile(join(fixture, 'package.json'), JSON.stringify(fixturePkg));
  await run(
    'npm',
    ['pack', '--pack-destination', archives, '--ignore-scripts'],
    fixture,
  );
  await run(
    'node',
    [
      cli,
      'plugin',
      'add',
      join(archives, 'csp-smoke-external-plugin-1.0.0.tgz'),
    ],
    customer,
  );
  await run('pnpm', ['build'], customer);
  async function verifyRoute(
    exists: boolean,
    directory = customer,
    support: false | 'teams' | 'slack' | 'telegram' = false,
    datadog = false,
  ) {
    const child = spawn(
      'node',
      [
        '--import',
        '@kieksme/csp-core/tracing-register',
        join(directory, 'dist-api/server.js'),
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          CSP_PORT: '3999',
          CSP_DEMO: 'true',
          CSP_TEAMS_DEMO: support === 'teams' ? 'true' : 'false',
          CSP_SLACK_DEMO: support === 'slack' ? 'true' : 'false',
          CSP_TELEGRAM_DEMO: support === 'telegram' ? 'true' : 'false',
          CSP_CONTACT_PHONE: '+49000',
          // Smoke runs without an OTLP collector; keep the SDK off and harmless.
          OTEL_SDK_DISABLED: 'true',
        },
        stdio: 'pipe',
      },
    );
    const exited = new Promise<void>((ok) => child.once('exit', () => ok()));
    let errors = '';
    child.stderr.on('data', (x) => (errors += x));
    try {
      let ready = false;
      for (let i = 0; i < 100; i++) {
        if (child.exitCode !== null) throw new Error('API failed: ' + errors);
        try {
          const response = await fetch('http://127.0.0.1:3999/health');
          if (response.ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((ok) => setTimeout(ok, 100));
      }
      assert(ready, 'API startup timeout: ' + errors);
      const route = await fetch('http://127.0.0.1:3999/api/v1/external');
      assert.equal(route.status, exists ? 200 : 404);
      const dd = await fetch('http://127.0.0.1:3999/api/v1/datadog/monitors');
      assert.equal(dd.status, datadog ? 200 : 404);
      if (datadog)
        assert(
          (await dd.json()).data.some(
            (m: { status: string }) => m.status === 'warning',
          ),
        );
      const chat = await fetch('http://127.0.0.1:3999/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Help' }] }),
      });
      assert.equal(chat.status, support ? 409 : 200);
      if (support) {
        const base = 'http://127.0.0.1:3999/api/v1/conversations';
        const created = await fetch(base, { method: 'POST' });
        assert.equal(created.status, 201);
        const c = await created.json();
        const send = await fetch(`${base}/${c.id}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: crypto.randomUUID(), content: 'Help' }),
        });
        assert.equal(send.status, 202);
        for (const action of ['take', 'reply', 'release', 'take', 'close']) {
          const response = await fetch(`${base}/${c.id}/demo`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action }),
          });
          assert.equal(response.status, 200);
        }
        const restored = await (await fetch(`${base}/${c.id}`)).json();
        assert.equal(restored.status, 'closed');
        assert(
          restored.messages.some((m: { kind: string }) => m.kind === 'support'),
        );
      } else
        assert(
          (await chat.text()).includes('event: done'),
          'Demo chat stream did not finish',
        );
    } finally {
      child.kill('SIGTERM');
      await exited;
    }
  }
  await verifyRoute(true);
  assert(
    (await readFile(join(customer, 'pnpm-lock.yaml'), 'utf8')).includes(
      'csp-smoke-external-plugin',
    ),
  );
  await run(
    'node',
    [cli, 'plugin', 'remove', 'csp-smoke-external-plugin'],
    customer,
  );
  await run('pnpm', ['build'], customer);
  await verifyRoute(false);
  await run(
    'node',
    [cli, 'plugin', 'add', overrides['@kieksme/csp-plugin-datadog'].slice(5)],
    customer,
  );
  await run('pnpm', ['build'], customer);
  await verifyRoute(false, customer, false, true);
  for (const asset of (await readdir(join(customer, 'dist/assets'))).filter(
    (a) => /\.(js|css)$/.test(a),
  ))
    assert(
      !(await readFile(join(customer, 'dist/assets', asset), 'utf8')).includes(
        'sentinel-not-for-browser',
      ),
      'Datadog secret leaked into browser',
    );
  await run(
    'node',
    [cli, 'plugin', 'remove', '@kieksme/csp-plugin-datadog'],
    customer,
  );
  await run('pnpm', ['build'], customer);
  await verifyRoute(false);
  const production = join(temp, 'production');
  await run(
    'pnpm',
    [
      '--filter',
      'csp-customer-template',
      'deploy',
      '--prod',
      '--legacy',
      production,
    ],
    root,
  );
  await verifyRoute(false, production);
  const supportPkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  supportPkg.dependencies['@kieksme/csp-plugin-teams'] = sdkVersion;
  await writeFile(pkgPath, JSON.stringify(supportPkg, null, 2));
  const supportProfile = JSON.parse(await readFile(profilePath, 'utf8'));
  supportProfile.plugins.push('@kieksme/csp-plugin-teams');
  supportProfile.chatSupport = { mode: 'demo' };
  await writeFile(profilePath, JSON.stringify(supportProfile, null, 2));
  // This fixture intentionally adds a package after its initial frozen installation.
  await run('pnpm', ['install', '--no-frozen-lockfile'], customer);
  await run('pnpm', ['build'], customer);
  await verifyRoute(false, customer, 'teams');
  delete supportPkg.dependencies['@kieksme/csp-plugin-teams'];
  supportPkg.dependencies['@kieksme/csp-plugin-slack'] = sdkVersion;
  supportProfile.plugins = supportProfile.plugins.filter(
    (p: string) => p !== '@kieksme/csp-plugin-teams',
  );
  supportProfile.plugins.push('@kieksme/csp-plugin-slack');
  await writeFile(pkgPath, JSON.stringify(supportPkg, null, 2));
  await writeFile(profilePath, JSON.stringify(supportProfile, null, 2));
  await run('pnpm', ['install', '--no-frozen-lockfile'], customer);
  await run('pnpm', ['build'], customer);
  await verifyRoute(false, customer, 'slack');
  delete supportPkg.dependencies['@kieksme/csp-plugin-slack'];
  supportPkg.dependencies['@kieksme/csp-plugin-telegram'] = sdkVersion;
  supportProfile.plugins = supportProfile.plugins.filter(
    (p: string) => p !== '@kieksme/csp-plugin-slack',
  );
  supportProfile.plugins.push('@kieksme/csp-plugin-telegram');
  await writeFile(pkgPath, JSON.stringify(supportPkg, null, 2));
  await writeFile(profilePath, JSON.stringify(supportProfile, null, 2));
  await run('pnpm', ['install', '--no-frozen-lockfile'], customer);
  await run('pnpm', ['build'], customer);
  await verifyRoute(false, customer, 'telegram');
  console.log(
    'Packed packages: fresh customer install, validation, root/subpath builds, referenced assets, secret scan, external plugin add/remove, production-only deployment, API routes and packed Teams, Slack and Telegram support takeover passed.',
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
