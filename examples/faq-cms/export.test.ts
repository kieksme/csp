import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmod,
  copyFile,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { getPayload, handleEndpoints, type Payload } from 'payload';
import { exportFaq } from './export';
import { migrations } from './migrations';

const demoContent = new URL('../../apps/demo/content.json', import.meta.url);

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'csp-faq-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const target = join(dir, 'content.json');
  await copyFile(demoContent, target);
  return { dir, target };
}

const faq = (position: number, question = 'Synthetische Frage') => ({
  position,
  question,
  answer: '**Synthetische Antwort**',
  category: 'Test',
});

const testDatabase = process.env.FAQ_CMS_TEST_DATABASE_URL;
const unmigratedDatabase = process.env.FAQ_CMS_TEST_UNMIGRATED_URL;
const origin = 'http://faq-test.localhost:5350';
const postgresTest = testDatabase ? test : test.skip;
const uninitializedTest = unmigratedDatabase ? test : test.skip;

function requireTestDatabase(value: string) {
  assert.match(new URL(value).pathname, /^\/csp_faq_test_[a-z0-9_]+$/);
}

postgresTest('PostgreSQL roles and export snapshots', async (t) => {
  const { target } = await fixture(t);
  requireTestDatabase(testDatabase!);
  process.env.PAYLOAD_SECRET = 'synthetic-faq-tests-local-only-secret';
  process.env.FAQ_CMS_DATABASE_URL = testDatabase;
  process.env.FAQ_CMS_ORIGIN = origin;
  const { default: config } = await import('./payload.config');
  const payload = await getPayload({ config });
  t.after(() => payload.destroy());
  assert.equal((await payload.count({ collection: 'users' })).totalDocs, 0);
  assert.equal((await payload.count({ collection: 'faq' })).totalDocs, 0);
  const permissions = await payload.db.pool.query(`
  SELECT has_schema_privilege('public', 'CREATE') AS ddl,
         has_table_privilege('public.payload_migrations', 'UPDATE') AS migration_write
`);
  assert.deepEqual(permissions.rows, [{ ddl: false, migration_write: false }]);
  const original = JSON.parse(await readFile(target, 'utf8'));

  const password = 'Synthetic-password-123!';
  async function request(
    path: string,
    method = 'GET',
    body?: object,
    token?: string,
    browser?: { origin?: string; cookie: string },
  ) {
    const headers = new Headers();
    if (body) headers.set('content-type', 'application/json');
    if (token) headers.set('authorization', `JWT ${token}`);
    if (browser) {
      headers.set('cookie', browser.cookie);
      if (browser.origin) headers.set('origin', browser.origin);
    }
    const url = new URL(`${origin}/api/${path}`);
    const incoming = new Request(url, {
      method,
      headers,
      body: JSON.stringify(body),
    });
    if (browser) {
      const { POST } = await import('./app/(payload)/api/[...slug]/route');
      return POST(incoming, { params: Promise.resolve({ slug: ['faq'] }) });
    }
    return handleEndpoints({ config, path: url.pathname, request: incoming });
  }

  async function login(email: string) {
    const response = await request('users/login', 'POST', {
      email,
      password,
    });
    assert.equal(response.status, 200);
    const { token } = await response.json();
    assert.ok(token);
    return token as string;
  }

  const bootstrap = await request('users/first-register', 'POST', {
    email: 'admin@example.test',
    password,
    role: 'viewer',
  });
  assert.equal(bootstrap.status, 200);
  const admin = await login('admin@example.test');
  const users = [];
  for (const role of ['editor', 'viewer']) {
    const email = `${role}@example.test`;
    const response = await request(
      'users',
      'POST',
      { email, password, role },
      admin,
    );
    assert.equal(response.status, 201);
    users.push((await response.json()).doc);
  }
  const editor = await login(users[0].email);
  const viewer = await login(users[1].email);

  const cookie = `payload-token=${editor}`;
  for (const foreignOrigin of [
    'http://faq-test.localhost:5351',
    'http://127.0.0.1:5350',
    'null',
    undefined,
  ]) {
    const response = await request('faq', 'POST', faq(90), undefined, {
      cookie,
      origin: foreignOrigin,
    });
    assert.equal(response.status, 403);
  }
  const sameOrigin = await request(
    'faq?draft=true',
    'POST',
    faq(90),
    undefined,
    {
      cookie,
      origin,
    },
  );
  assert.equal(sameOrigin.status, 201);

  async function save(path: string, method: 'POST' | 'PATCH', data: object) {
    const response = await request(path, method, data, editor);
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).doc.id as number;
  }

  const second = await save('faq', 'POST', {
    ...faq(20, 'Testfrage B'),
    _status: 'published',
  });
  const first = await save('faq', 'POST', {
    ...faq(10, 'Testfrage A'),
    _status: 'published',
  });
  const draft = await save('faq?draft=true', 'POST', {
    question: 'PRIVATER ENTWURF',
  });
  const versions = await request('faq/versions', 'GET', undefined, editor);
  assert.equal(versions.status, 200);
  const { docs } = await versions.json();
  const versionPath = `faq/versions/${docs[0].id}`;

  for (const token of [undefined, viewer]) {
    for (const path of [
      'faq?draft=true',
      `faq/${draft}?draft=true`,
      'faq/versions',
      versionPath,
    ]) {
      assert.equal(
        (await request(path, 'GET', undefined, token)).status,
        403,
        path,
      );
    }
    for (const [path, method, data] of [
      ['faq?draft=true', 'POST', faq(90)],
      ['faq', 'POST', { ...faq(90), _status: 'published' }],
      [`faq/${first}?draft=true`, 'PATCH', { answer: 'Gesperrt' }],
      [`faq/${draft}`, 'PATCH', { ...faq(90), _status: 'published' }],
      [`faq/${first}?unpublishAllLocales=true`, 'PATCH', { _status: 'draft' }],
    ] as const) {
      assert.equal(
        (await request(path, method, data, token)).status,
        403,
        path,
      );
    }
  }
  assert.equal(
    (await request(`users/${users[0].id}`, 'PATCH', { role: 'admin' }, editor))
      .status,
    403,
  );
  assert.equal(
    (
      await request(
        'users',
        'POST',
        { email: 'extra@example.test', password, role: 'admin' },
        editor,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request('users/first-register', 'POST', {
        email: 'extra@example.test',
        password,
      })
    ).status,
    403,
  );

  for (const data of [{}, { ...faq(0), answer: '  ' }, faq(-1), faq(1.5)]) {
    const response = await request(
      `faq/${draft}`,
      'PATCH',
      { ...data, _status: 'published' },
      editor,
    );
    assert.equal(response.status, 400, await response.text());
  }

  async function exported() {
    await exportFaq(payload, target);
    const result = JSON.parse(await readFile(target, 'utf8'));
    assert.deepEqual({ ...result, faq: original.faq }, original);
    return result.faq;
  }

  const expected = [first, second].map((id, index) => {
    const { position: _position, ...data } = faq(
      0,
      `Testfrage ${index ? 'B' : 'A'}`,
    );
    return { id: `cms-${id}`, ...data };
  });
  assert.deepEqual(await exported(), expected);

  const revised = '**Neue Antwort**';
  await save(`faq/${first}?draft=true`, 'PATCH', { answer: revised });
  assert.deepEqual(await exported(), expected);
  await save(`faq/${first}`, 'PATCH', {
    ...faq(10, 'Testfrage A'),
    answer: revised,
    _status: 'published',
  });
  expected[0].answer = revised;
  assert.deepEqual(await exported(), expected);

  await save(`faq/${second}?unpublishAllLocales=true`, 'PATCH', {
    _status: 'draft',
  });
  assert.deepEqual(await exported(), [expected[0]]);
  await save(`faq/${first}?unpublishAllLocales=true`, 'PATCH', {
    _status: 'draft',
  });
  assert.deepEqual(await exported(), []);

  const ids = [];
  for (let index = 0; index < 101; index++) {
    const doc = await payload.create({
      collection: 'faq',
      data: { ...faq(0), _status: 'published' },
    });
    ids.push(`cms-${doc.id}`);
  }
  const withdrawn = Number(ids[0].slice('cms-'.length));
  const find: Payload['find'] = async (options) => {
    const result = await payload.find(options);
    if (options.collection === 'faq' && options.page === 1) {
      assert.equal(result.hasNextPage, true);
      await save(`faq/${withdrawn}?unpublishAllLocales=true`, 'PATCH', {
        _status: 'draft',
      });
    }
    return result;
  };
  await exportFaq({ db: payload.db, find }, target);
  const sortedIds = ids.sort((a, b) => a.localeCompare(b, 'en'));
  const snapshot = JSON.parse(await readFile(target, 'utf8'));
  assert.deepEqual(
    snapshot.faq.map((entry: { id: string }) => entry.id),
    sortedIds,
  );
  assert.deepEqual(
    (await exported()).map((entry: { id: string }) => entry.id),
    sortedIds.filter((id) => id !== `cms-${withdrawn}`),
  );
});

uninitializedTest('CLI preserves bytes for invalid sources', async (t) => {
  const { target } = await fixture(t);
  const original = await readFile(target);
  requireTestDatabase(unmigratedDatabase!);
  const missing = new URL(unmigratedDatabase!);
  missing.pathname = `/csp_faq_test_missing_${process.pid}`;
  for (const url of [unmigratedDatabase!, missing.href]) {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'export-cli.ts', target],
      {
        env: {
          ...process.env,
          FAQ_CMS_DATABASE_URL: url,
          FAQ_CMS_ORIGIN: origin,
          PAYLOAD_SECRET: 'synthetic-faq-tests-local-only-secret',
        },
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    assert.equal(result.status, 1, result.error?.message);
    assert.match(result.stderr, /FAQ-Export fehlgeschlagen/);
    assert.deepEqual(await readFile(target), original);
  }
});

test('failed retrieval, validation and file writes preserve the target bytes', async (t) => {
  const { dir, target } = await fixture(t);
  const db = {
    beginTransaction: async () => 'synthetic-snapshot',
    commitTransaction: async () => {},
    rollbackTransaction: async () => {},
  };
  const find: Payload['find'] = async ({ collection }) =>
    ({
      docs: collection === 'payload-migrations' ? migrations : [],
      hasNextPage: false,
    }) as never;
  const original = await readFile(target);
  await assert.rejects(
    exportFaq(
      {
        db,
        find: async () => {
          throw new Error('synthetic retrieval failure');
        },
      },
      target,
    ),
    /synthetic retrieval failure/,
  );
  assert.deepEqual(await readFile(target), original);

  const invalid = Buffer.from(
    '{"processes":[{"id":"incident","href":"javascript:invalid"}]}\n',
  );
  await writeFile(target, invalid);
  await assert.rejects(exportFaq({ db, find }, target), /URL/);
  assert.deepEqual(await readFile(target), invalid);

  await writeFile(target, original);
  await chmod(dir, 0o500);
  try {
    await assert.rejects(exportFaq({ db, find }, target), { code: 'EACCES' });
    assert.deepEqual(await readFile(target), original);
  } finally {
    await chmod(dir, 0o700);
  }
});

test('a concurrent content edit survives and another export waits for a retry', async (t) => {
  const { target } = await fixture(t);
  const updated = JSON.parse(await readFile(target, 'utf8'));
  updated.tickets[0].title = 'Parallele Ticketänderung';
  const numericMetadata = '[9007199254740993,1e400,1e-400,-0]';
  const editedBytes = `{"metadata":${numericMetadata},${JSON.stringify(updated).slice(1)}\n`;
  const db = {
    beginTransaction: async () => 'synthetic-snapshot',
    commitTransaction: async () => {},
    rollbackTransaction: async () => {},
  };
  const find: Payload['find'] = async ({ collection }) =>
    ({
      docs:
        collection === 'payload-migrations'
          ? migrations
          : [{ ...faq(0), id: 1 }],
      hasNextPage: false,
    }) as never;
  const editingFind: Payload['find'] = async (options) => {
    if (options.collection === 'faq') {
      await assert.rejects(exportFaq({ db, find }, target), /gesperrt/);
      await writeFile(target, editedBytes);
    }
    return find(options);
  };
  await assert.rejects(
    exportFaq({ db, find: editingFind }, target),
    /während des Exports geändert/,
  );
  assert.equal(await readFile(target, 'utf8'), editedBytes);
  await exportFaq({ db, find }, target);
  const exportedText = await readFile(target, 'utf8');
  const { metadata, ...result } = JSON.parse(exportedText);
  assert.deepEqual(metadata, [9007199254740992, Infinity, 0, -0]);
  assert.equal(
    exportedText.match(/"metadata":\s*(\[[^\]]+\])/)?.[1].replace(/\s/g, ''),
    numericMetadata,
  );
  assert.deepEqual({ ...result, faq: updated.faq }, updated);
  assert.equal(result.faq[0].id, 'cms-1');
});
