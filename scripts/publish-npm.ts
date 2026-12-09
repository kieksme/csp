/**
 * Publishes all public workspace packages to npmjs via Trusted Publishing (OIDC).
 *
 * Why not `pnpm publish`? The OIDC token exchange lives in the npm CLI. The
 * packages use `workspace:` ranges, so they are packed with `pnpm pack`
 * (which rewrites them to real versions) and the resulting tarballs are
 * published with `npm publish`.
 *
 * Versions that already exist in the registry are skipped, so a re-run after
 * a partial failure only publishes what is still missing.
 *
 * Env:
 *   PUBLISH_REGISTRY  Target registry (default https://registry.npmjs.org)
 * Args:
 *   --dry-run         Pass --dry-run to `npm publish` (no upload)
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Result = { code: number; output: string };

function run(cmd: string, args: string[], cwd: string): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, shell: false });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code: code ?? 1, output }));
  });
}

async function mustRun(cmd: string, args: string[], cwd: string) {
  const result = await run(cmd, args, cwd);
  if (result.code !== 0) {
    throw new Error(
      `${cmd} ${args.join(' ')} failed (${result.code}):\n${result.output}`,
    );
  }
  return result.output;
}

const registry = process.env.PUBLISH_REGISTRY ?? 'https://registry.npmjs.org';
const dryRun = process.argv.includes('--dry-run');
const root = process.cwd();

async function isPublished(name: string, version: string, cwd: string) {
  const result = await run(
    'npm',
    [
      'view',
      `${name}@${version}`,
      'version',
      '--registry',
      registry,
      '--prefer-online',
    ],
    cwd,
  );
  if (result.code === 0) return true;
  // Only a clean "not found" means "not published yet"; anything else (network,
  // auth, registry outage) must not be mistaken for a missing version.
  if (result.output.includes('E404')) return false;
  throw new Error(`Cannot check ${name}@${version}:\n${result.output}`);
}

const archives = await mkdtemp(join(tmpdir(), 'csp-publish-'));
const failures: string[] = [];
try {
  for (const directory of (await readdir(join(root, 'packages'))).sort()) {
    const cwd = join(root, 'packages', directory);
    const pkg = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
    if (pkg.private) continue;
    try {
      if (await isPublished(pkg.name, pkg.version, cwd)) {
        console.log(`skip ${pkg.name}@${pkg.version} (already published)`);
        continue;
      }
      await mustRun('pnpm', ['pack', '--pack-destination', archives], cwd);
      const tarball = join(
        archives,
        `${pkg.name.replace('@', '').replace('/', '-')}-${pkg.version}.tgz`,
      );
      const args = [
        'publish',
        tarball,
        '--access',
        'public',
        '--registry',
        registry,
        ...(dryRun ? ['--dry-run'] : []),
      ];
      console.log(
        `publish ${pkg.name}@${pkg.version}${dryRun ? ' (dry run)' : ''}`,
      );
      console.log(await mustRun('npm', args, cwd));
    } catch (error) {
      console.error(`::error::${pkg.name}@${pkg.version} failed`);
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      // EOTP: npm asked for a one-time password, i.e. it did not authenticate
      // via OIDC. Typical cause: missing/mismatched Trusted Publisher entry.
      if (message.includes('EOTP')) {
        console.error(
          '::error::npm requires an interactive one-time password, so Trusted Publishing was not used. Configure the Trusted Publisher (repo kieksme/csp, workflow release.yml) for every package on npmjs.com. See Contribute.md.',
        );
      }
      failures.push(pkg.name);
    }
  }
} finally {
  await rm(archives, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`Publishing failed for: ${failures.join(', ')}`);
  process.exit(1);
}
