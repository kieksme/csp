import { createHash } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import type {
  AdminDatabase,
  AdminDbClient,
  AdminMigration,
} from '@kieksme/csp-sdk';

/**
 * Advisory-lock key of the admin migration runner (`pg_advisory_xact_lock(class, id)`).
 * Deliberately different from the key of the support store, so the two never block each other.
 */
const MIGRATION_LOCK_CLASS = 724190347;
const MIGRATION_LOCK_ID = 1;
const MIGRATION_TIMEOUT = '120s';
const HEALTH_TIMEOUT_MS = 2000;
const MODULE_ID = /^[a-z][a-z0-9-]*$/;

/** Own, safe-to-show failure; messages never carry the connection URL. */
class MigrationError extends Error {}

/** `err.code` of pg and Node errors (e.g. `ECONNREFUSED`, `28P01`); anything else is dropped. */
function safeCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(code)
    ? code
    : undefined;
}
/** Fresh error without `cause`: pg errors can carry host, database and user names. */
function generic(message: string, original: unknown) {
  const code = safeCode(original);
  return Object.assign(
    new Error(code ? `${message} (${code})` : message),
    code ? { code } : {},
  );
}

const view = (client: Pick<PoolClient, 'query'>): AdminDbClient => ({
  async query<R>(text: string, params?: unknown[]) {
    const result = await client.query(text, params);
    return { rows: result.rows as R[], rowCount: result.rowCount };
  },
});

/** Rejects bad input before any database access. */
export function validateMigrations(
  module: string,
  migrations: AdminMigration[],
) {
  if (!MODULE_ID.test(module))
    throw new MigrationError(`Invalid admin migration module: ${module}`);
  let previous = 0;
  for (const m of migrations) {
    if (!Number.isInteger(m.version) || m.version <= previous)
      throw new MigrationError(
        `Admin migrations of ${module} need positive, strictly ascending versions`,
      );
    if (!m.name || !m.sql)
      throw new MigrationError(
        `Admin migration ${module}/${m.version} needs a name and sql`,
      );
    previous = m.version;
  }
}

/** Opens the pool and proves the connection. The caller owns `close`. */
export async function openAdminDatabase(
  url: string,
): Promise<{ db: AdminDatabase; close: () => Promise<void> }> {
  const pool = new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  // Idle-client errors would crash the process; their text may hold host names.
  pool.on('error', () => {});
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end().catch(() => {});
    throw generic('Admin database is not reachable', err);
  }

  async function transaction<T>(fn: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      // A client whose rollback fails must not return to the pool.
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw err;
    } finally {
      client.release(broken);
    }
  }

  /** One transaction that holds the migration lock; the state is read only after it is ours. */
  const locked = <T>(fn: (client: PoolClient) => Promise<T>) =>
    transaction(async (client) => {
      await client.query(
        `SET LOCAL statement_timeout = '${MIGRATION_TIMEOUT}'`,
      );
      // Blocks parallel starts until the holder commits or rolls back.
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [
        MIGRATION_LOCK_CLASS,
        MIGRATION_LOCK_ID,
      ]);
      return fn(client);
    });

  const migrated = new Set<string>();
  async function migrate(module: string, migrations: AdminMigration[]) {
    validateMigrations(module, migrations);
    if (migrated.has(module))
      throw new MigrationError(`Admin migrations of ${module} already ran`);
    migrated.add(module);
    let step = module;
    try {
      // Committed on its own, so the version table survives a failing migration.
      await locked((client) =>
        client.query(`CREATE TABLE IF NOT EXISTS csp_admin_migrations (
          module text NOT NULL, version integer NOT NULL, name text NOT NULL,
          checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (module, version))`),
      );
      await locked(async (client) => {
        const applied = new Map<number, string>(
          (
            await client.query(
              'SELECT version, checksum FROM csp_admin_migrations WHERE module = $1',
              [module],
            )
          ).rows.map((r) => [r.version, r.checksum]),
        );
        const checksum = (m: AdminMigration) =>
          createHash('sha256').update(m.sql).digest('hex');
        for (const m of migrations) {
          const known = applied.get(m.version);
          if (known !== undefined && known !== checksum(m))
            throw new MigrationError(
              `Admin migration ${module}/${m.version} changed after it was applied`,
            );
        }
        for (const m of migrations) {
          if (applied.has(m.version)) continue;
          step = `${module}/${m.version}`;
          await client.query(m.sql);
          await client.query(
            'INSERT INTO csp_admin_migrations (module, version, name, checksum) VALUES ($1, $2, $3, $4)',
            [module, m.version, m.name, checksum(m)],
          );
        }
      });
    } catch (err) {
      if (err instanceof MigrationError) throw err;
      throw generic(`Admin migration ${step} failed`, err);
    }
  }

  const db: AdminDatabase = {
    ...view(pool),
    transaction: (fn) => transaction((client) => fn(view(client))),
    migrate,
    async health() {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          pool.query('SELECT 1'),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('timeout')),
              HEALTH_TIMEOUT_MS,
            );
          }),
        ]);
        return { ok: true };
      } catch {
        return { ok: false };
      } finally {
        clearTimeout(timer);
      }
    },
  };
  return { db, close: () => pool.end() };
}
