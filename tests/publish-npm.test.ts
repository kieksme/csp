import { execFileSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const script = new URL('../scripts/publish-npm.ts', import.meta.url).pathname;
const tsx = new URL('../node_modules/.bin/tsx', import.meta.url).pathname;
let temp: string;

// Fake `pnpm` and `npm` record their calls; no network, no real publishing.
async function setup(published: string[]) {
  temp = await mkdtemp(join(tmpdir(), 'csp-publish-npm-'));
  const bin = join(temp, 'bin');
  await mkdir(bin);
  const log = join(temp, 'calls.log');
  await writeFile(
    join(bin, 'pnpm'),
    `#!/bin/bash\necho "pnpm $*" >> "${log}"\ndest="\${3}"\nname=$(node -p "require('./package.json').name.replace('@','').replace('/','-')+'-'+require('./package.json').version")\ntouch "$dest/$name.tgz"\n`,
  );
  await writeFile(
    join(bin, 'npm'),
    `#!/bin/bash\necho "npm $*" >> "${log}"\nif [ "$1" = publish ] && [[ "$2" == *csp-otp* ]]; then echo "npm error code EOTP"; exit 1; fi\nif [ "$1" = view ]; then\n  case " ${published.join(' ')} " in *" $2 "*) echo "\${2##*@}"; exit 0;; esac\n  if [ "$2" = "@kieksme/csp-broken@1.0.0" ]; then echo "npm ERR! network"; exit 1; fi\n  echo "npm ERR! code E404"; exit 1\nfi\nexit 0\n`,
  );
  await chmod(join(bin, 'pnpm'), 0o755);
  await chmod(join(bin, 'npm'), 0o755);
  for (const [dir, pkg] of Object.entries({
    a: { name: '@kieksme/csp-a', version: '1.0.0' },
    b: { name: '@kieksme/csp-b', version: '1.0.0' },
    app: { name: 'app', version: '1.0.0', private: true },
  })) {
    await mkdir(join(temp, 'packages', dir), { recursive: true });
    await writeFile(
      join(temp, 'packages', dir, 'package.json'),
      JSON.stringify(pkg),
    );
  }
  return { bin, log };
}

function runScript(bin: string, args: string[] = []) {
  return execFileSync(tsx, [script, ...args], {
    cwd: temp,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
}

afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

it('packs with pnpm and publishes tarballs with npm, skipping private packages', async () => {
  const { bin, log } = await setup([]);
  runScript(bin);
  const calls = (await readFile(log, 'utf8')).trim().split('\n');
  expect(calls.filter((c) => c.startsWith('pnpm pack'))).toHaveLength(2);
  const publishes = calls.filter((c) => c.startsWith('npm publish'));
  expect(publishes).toHaveLength(2);
  for (const call of publishes) {
    expect(call).toMatch(
      /\.tgz --access public --registry https:\/\/registry\.npmjs\.org$/,
    );
  }
  expect(calls.join('\n')).not.toContain(' app');
});

it('skips versions that already exist in the registry', async () => {
  const { bin, log } = await setup(['@kieksme/csp-a@1.0.0']);
  const out = runScript(bin);
  expect(out).toContain('skip @kieksme/csp-a@1.0.0');
  const calls = await readFile(log, 'utf8');
  expect(calls).toContain('kieksme-csp-b-1.0.0.tgz');
  expect(calls).not.toContain('kieksme-csp-a-1.0.0.tgz');
});

it('forwards --dry-run to npm publish', async () => {
  const { bin, log } = await setup([]);
  runScript(bin, ['--dry-run']);
  const publishes = (await readFile(log, 'utf8'))
    .split('\n')
    .filter((c) => c.startsWith('npm publish'));
  expect(publishes.length).toBeGreaterThan(0);
  for (const call of publishes) expect(call).toContain('--dry-run');
});

it('fails when a registry check errors instead of treating it as unpublished', async () => {
  const { bin, log } = await setup([]);
  await mkdir(join(temp, 'packages/broken'));
  await writeFile(
    join(temp, 'packages/broken/package.json'),
    JSON.stringify({ name: '@kieksme/csp-broken', version: '1.0.0' }),
  );
  expect(() => runScript(bin)).toThrow();
  const calls = await readFile(log, 'utf8');
  // The other packages are still attempted; the broken one is never published.
  expect(calls).toContain('kieksme-csp-a-1.0.0.tgz');
  expect(calls).not.toContain('kieksme-csp-broken-1.0.0.tgz');
});

it('explains EOTP failures as a missing Trusted Publisher and still fails', async () => {
  const { bin } = await setup([]);
  await mkdir(join(temp, 'packages/otp'));
  await writeFile(
    join(temp, 'packages/otp/package.json'),
    JSON.stringify({ name: '@kieksme/csp-otp', version: '1.0.0' }),
  );
  let stderr = '';
  try {
    runScript(bin);
  } catch (error) {
    stderr = String((error as { stderr?: string }).stderr);
  }
  expect(stderr).toContain(
    '::error::npm requires an interactive one-time password',
  );
  expect(stderr).toContain('Publishing failed for: @kieksme/csp-otp');
});
