import {
  mkdtemp,
  lstat,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Payload } from 'payload';
import { publicConfig } from '../../packages/core/dist/config.js';

export async function exportFaq(
  payload: Pick<Payload, 'find'>,
  target: string,
) {
  target = resolve(target);
  const info = await lstat(target);
  if (!info.isFile())
    throw new Error('Ziel muss eine bestehende reguläre Datei sein.');
  const original = JSON.parse(await readFile(target, 'utf8'));
  if (!original || typeof original !== 'object' || Array.isArray(original))
    throw new Error('Die Inhaltsdatei muss ein JSON-Objekt enthalten.');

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
    });
    for (const { id, position, category, question, answer } of result.docs) {
      entries.push({ position, id: `cms-${id}`, category, question, answer });
    }
    if (!result.hasNextPage) break;
    page++;
  }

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
    await rename(staged, target);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
