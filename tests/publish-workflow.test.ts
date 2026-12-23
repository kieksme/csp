import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

const root = new URL('../', import.meta.url);
const workflow = parse(
  await readFile(new URL('.github/workflows/release.yml', root), 'utf8'),
);
const publish = workflow.jobs.publish;
const selectRegistry = publish.steps.find(
  (step: { name?: string }) => step.name === 'Select publishing registry',
);

it('publishes independently: npmjs via OIDC trusted publishing, GitHub Packages via token', () => {
  expect(publish.strategy['fail-fast']).toBe(false);
  expect(publish.strategy.matrix.include).toEqual([
    { target: 'npmjs', registry: 'https://registry.npmjs.org' },
    { target: 'GitHub Packages', registry: 'https://npm.pkg.github.com' },
  ]);
  expect(publish.permissions.packages).toBe('write');
  // OIDC trusted publishing needs the id-token permission and no stored npm token.
  expect(publish.permissions['id-token']).toBe('write');
  const npm = publish.steps.find(
    (step: { name?: string }) => step.name === 'Publish to npmjs',
  );
  const github = publish.steps.find(
    (step: { name?: string }) => step.name === 'Publish to GitHub Packages',
  );
  expect(npm.if).toBe("matrix.target == 'npmjs'");
  expect(npm.env?.NODE_AUTH_TOKEN).toBeUndefined();
  expect(JSON.stringify(workflow)).not.toContain('NPM_AUTH_TOKEN');
  expect(github.if).toBe("matrix.target == 'GitHub Packages'");
  expect(github.env.NODE_AUTH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
  // npmjs must not get a generated .npmrc with a placeholder token that would shadow OIDC.
  const setupNode = publish.steps.find((step: { uses?: string }) =>
    step.uses?.startsWith('actions/setup-node'),
  );
  expect(setupNode.with['registry-url']).toBe(
    "${{ matrix.target == 'GitHub Packages' && matrix.registry || '' }}",
  );
  expect(
    publish.steps.some(
      (step: { name?: string }) =>
        step.name === 'Check npm publishing credentials',
    ),
  ).toBe(false);
});

// Fake `pnpm`: the package named in FAIL_PACKAGE fails, all others publish.
// Every call is appended to CALLS_FILE so tests can see which packages were tried.
async function runNpmPublishStep(
  failPackage: string | undefined,
  status: number,
  message: string,
) {
  const temp = await mkdtemp(join(tmpdir(), 'csp-publish-test-'));
  try {
    const calls = join(temp, 'calls.log');
    await writeFile(
      join(temp, 'pnpm'),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> "$CALLS_FILE"\nif [ "$2" = "--filter" ] && [ "$3" = "$FAIL_PACKAGE" ]; then\n  printf '%s\\n' "$PUBLISH_MESSAGE"\n  exit "$PUBLISH_STATUS"\nfi\nprintf 'published %s\\n' "$3"\n`,
      { mode: 0o755 },
    );
    const npm = publish.steps.find(
      (step: { name?: string }) => step.name === 'Publish to npmjs',
    );
    const result = spawnSync('bash', ['-e', '-c', npm.run], {
      cwd: root.pathname,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${temp}:${process.env.PATH}`,
        CALLS_FILE: calls,
        FAIL_PACKAGE: failPackage ?? '',
        PUBLISH_MESSAGE: message,
        PUBLISH_STATUS: String(status),
      },
    });
    const called = (await readFile(calls, 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean);
    return { result, called };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const packageDirectories = (
  await readdir(new URL('packages/', root), { withFileTypes: true })
)
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const packageNames = (
  await Promise.all(
    packageDirectories.map(async (directory) =>
      JSON.parse(
        await readFile(
          new URL(`packages/${directory}/package.json`, root),
          'utf8',
        ),
      ),
    ),
  )
).map((pkg) => pkg.name as string);

it('publishes every package and succeeds when all work', async () => {
  const { result, called } = await runNpmPublishStep(undefined, 0, '');
  expect(result.status).toBe(0);
  expect(called).toHaveLength(packageNames.length);
});

it.each([
  ['OTP failure', 7, 'ERR_PNPM_OTP_NON_INTERACTIVE', true],
  ['OIDC exchange failure', 9, 'OIDC token exchange failed: 404', true],
  ['other failure', 3, 'registry unavailable', false],
])(
  'fails the step but still tries all other packages on %s',
  async (_name, status, message, diagnostic) => {
    const failing = packageNames[0];
    const { result, called } = await runNpmPublishStep(
      failing,
      status,
      message,
    );
    expect(result.status).toBe(1);
    // No bail: every package is attempted, not only those before the failure.
    expect(called).toHaveLength(packageNames.length);
    for (const name of packageNames) {
      expect(called.some((call) => call.includes(`--filter ${name} `))).toBe(
        true,
      );
    }
    expect(result.stdout).toContain(message);
    expect(result.stdout).toContain(
      `::error::npm publish failed for: ${failing}`,
    );
    expect(
      result.stdout.includes('::error::npm trusted publishing failed'),
    ).toBe(diagnostic);
  },
);

it.each(['https://registry.npmjs.org', 'https://npm.pkg.github.com'])(
  'packs the selected registry %s without changing names or versions',
  async (registry) => {
    const temp = await mkdtemp(join(tmpdir(), 'csp-registry-test-'));
    try {
      const originals = new Map();
      for (const directory of packageDirectories) {
        const relative = `packages/${directory}/package.json`;
        const contents = await readFile(new URL(relative, root), 'utf8');
        originals.set(directory, JSON.parse(contents));
        await mkdir(join(temp, 'packages', directory), { recursive: true });
        await writeFile(join(temp, relative), contents);
      }
      // Execute the actual workflow step against copied manifests.
      execFileSync('bash', ['-e', '-c', selectRegistry.run], {
        cwd: temp,
        env: {
          ...process.env,
          PUBLISH_REGISTRY: registry,
          GITHUB_REPOSITORY: 'kieksme/csp',
        },
      });
      for (const [directory, original] of originals) {
        const pkg = JSON.parse(
          await readFile(
            join(temp, 'packages', directory, 'package.json'),
            'utf8',
          ),
        );
        expect(pkg.name).toBe(original.name);
        expect(pkg.version).toBe(original.version);
        expect(pkg.dependencies).toEqual(original.dependencies);
        expect(pkg.publishConfig).toEqual({ access: 'public', registry });
        expect(pkg.repository.url).toBe(
          'git+https://github.com/kieksme/csp.git',
        );
        expect(pkg.repository.directory).toBe(original.repository.directory);
      }
      const cwd = join(temp, 'packages/sdk');
      const [archive] = JSON.parse(
        execFileSync('npm', ['pack', '--ignore-scripts', '--json'], {
          cwd,
          encoding: 'utf8',
        }),
      );
      const packed = JSON.parse(
        execFileSync(
          'tar',
          ['-xOf', archive.filename, 'package/package.json'],
          {
            cwd,
            encoding: 'utf8',
          },
        ),
      );
      expect(packed.publishConfig.registry).toBe(registry);
      expect(packed.name).toBe('@kieksme/csp-sdk');
      expect(packed.version).toBe(originals.get('sdk').version);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
