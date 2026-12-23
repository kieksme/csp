import { lstatSync, readFileSync, renameSync } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { Payload } from 'payload';
import { migrations } from './migrations';
import { publicConfig } from '../../packages/core/dist/config.js';

type ExportSource = Pick<Payload, 'find'> & {
  db: Pick<
    Payload['db'],
    'beginTransaction' | 'commitTransaction' | 'rollbackTransaction'
  >;
};

async function readPublishedFaq(payload: ExportSource) {
  const { db } = payload;
  const transactionID = await db.beginTransaction({
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });
  if (transactionID == null) throw new Error('Datenbank-Snapshot fehlt.');

  try {
    const { docs } = await payload.find({
      collection: 'payload-migrations',
      where: {
        batch: { greater_than: 0 },
        name: { in: migrations.map(({ name }) => name) },
      },
      overrideAccess: true,
      pagination: false,
      depth: 0,
      req: { transactionID },
    });
    const applied = new Set(docs.map(({ name }) => name));
    if (migrations.some(({ name }) => !applied.has(name)))
      throw new Error('CMS-Datenbank wurde nicht vollständig migriert.');

    const entries = [];
    let page = 1;
    for (;;) {
      const result = await payload.find({
        collection: 'faq',
        draft: false,
        where: { _status: { equals: 'published' } },
        overrideAccess: true,
        sort: 'id',
        depth: 0,
        limit: 100,
        page,
        req: { transactionID },
      });
      for (const { id, position, category, question, answer } of result.docs) {
        entries.push({ position, id: `cms-${id}`, category, question, answer });
      }
      if (!result.hasNextPage) break;
      page++;
    }
    await db.commitTransaction(transactionID);
    return entries;
  } catch (error) {
    await db.rollbackTransaction(transactionID);
    throw error;
  }
}

export class ExportConflict extends Error {}

// TypeScript's JSON definitions do not yet include the ES2025 source APIs.
const sourceJson = JSON as unknown as {
  parse(
    text: string,
    reviver: (
      key: string,
      value: unknown,
      context: { source: string },
    ) => unknown,
  ): unknown;
  rawJSON(text: string): unknown;
};

export async function exportFaq(payload: ExportSource, target: string) {
  target = resolve(target);
  target = join(await realpath(dirname(target)), basename(target));
  const lock = `${target}.faq-export.lock`;
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new ExportConflict(
        'Die Inhaltsdatei ist gesperrt. Wiederhole den Export nach dem laufenden Vorgang.',
      );
    throw error;
  }

  try {
    await replaceFaq(payload, target);
  } finally {
    await rmdir(lock);
  }
}

async function replaceFaq(payload: ExportSource, target: string) {
  const info = await lstat(target);
  if (!info.isFile())
    throw new Error('Ziel muss eine bestehende reguläre Datei sein.');
  const originalBytes = await readFile(target);
  const original = sourceJson.parse(
    originalBytes.toString('utf8'),
    (_key, value, context) =>
      typeof value === 'number' ? sourceJson.rawJSON(context.source) : value,
  );
  if (!original || typeof original !== 'object' || Array.isArray(original))
    throw new Error('Die Inhaltsdatei muss ein JSON-Objekt enthalten.');

  const entries = await readPublishedFaq(payload);

  entries.sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id, 'en'),
  );
  const faq = entries.map(({ id, category, question, answer }) => ({
    id,
    category,
    question,
    answer,
  }));
  const tempDir = await mkdtemp(join(dirname(target), '.faq-export-'));
  const staged = join(tempDir, 'content.json');
  try {
    await writeFile(
      staged,
      JSON.stringify({ ...original, faq }, null, 2) + '\n',
      {
        mode: info.mode & 0o777,
      },
    );
    publicConfig({ CSP_CONTENT_PATH: staged });
    const current = lstatSync(target, { throwIfNoEntry: false });
    if (
      !current?.isFile() ||
      current.dev !== info.dev ||
      current.ino !== info.ino ||
      current.mode !== info.mode ||
      !originalBytes.equals(readFileSync(target))
    )
      throw new ExportConflict(
        'Die Inhaltsdatei wurde während des Exports geändert. Wiederhole den Export.',
      );
    renameSync(staged, target);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
