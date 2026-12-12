import AxeBuilder from '@axe-core/playwright';
import {
  test,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
  type WebSocketRoute,
} from '@playwright/test';
import { intlLocale } from '../../packages/sdk/src/i18n.js';

// Two hosts from tests/helpers/admin-chats-server.ts: 3023 with the real
// realtime hub, 3024 without it. The tests steer them only through
// POST /__chats/reset and /__chats/record: the host stores a synthetic
// conversation first and then publishes on `chats`.
const LIVE = 'http://127.0.0.1:3023';
const POLLING = 'http://127.0.0.1:3024';
const KUMA = 'http://127.0.0.1:3022';
// Polling interval of the view (15 s after the previous fetch) plus request tolerance.
const POLL_MS = 15000;
const POLL_WAIT = POLL_MS + 6000;
// The host on 3024 configures CSP_ADMIN_CHATS_POLL_SECONDS=5 (see playwright.config.ts).
const CONFIGURED_POLL_MS = 5000;

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
const noOverflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

interface Record {
  message?: string;
  answer?: string;
  conversationId?: string;
  result?: 'ok' | 'error' | 'aborted';
  sourceIds?: string[];
  at?: number;
}
const reset = (
  request: APIRequestContext,
  body: { seed?: boolean; count?: number; metadata?: boolean } = {},
  origin = LIVE,
) => request.post(`${origin}/__chats/reset`, { data: body });
async function record(
  request: APIRequestContext,
  body: Record = {},
  origin = LIVE,
): Promise<string> {
  const response = await request.post(`${origin}/__chats/record`, {
    data: body,
  });
  return ((await response.json()) as { id: string }).id;
}

/** Collects the requests to the chats API; every one of them must be a GET. */
function trackRequests(page: Page) {
  const seen: { method: string; url: string }[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/admin/api/v1/chats'))
      seen.push({ method: request.method(), url: request.url() });
  });
  return seen;
}
const allGet = (seen: { method: string }[]) =>
  expect(seen.length > 0 && seen.every((r) => r.method === 'GET')).toBe(true);

async function signIn(page: Page, origin = LIVE, path = 'chats') {
  await page.goto(`${origin}/admin/${path}`);
  await page.getByRole('button', { name: /Demo/ }).click();
  await expect(page.locator('.account-trigger')).toBeVisible();
}
async function openChats(page: Page, origin = LIVE) {
  await signIn(page, origin);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Chats' }),
  ).toBeVisible();
}

const listUrl = (url: URL) => url.pathname === '/admin/api/v1/chats';
const detailUrl = (url: URL) => url.pathname.startsWith('/admin/api/v1/chats/');

const rows = (page: Page) => page.locator('.chats-list > li');
const ids = (page: Page) =>
  rows(page).evaluateAll((items) =>
    items.map((item) => item.getAttribute('data-chat-id')),
  );
const detail = (page: Page) => page.locator('.chats-detail');
const live = (page: Page) => page.locator('.chats-view [aria-live="polite"]');
const rowButton = (row: Locator) => row.getByRole('button');
const loadMore = (page: Page) =>
  page.getByRole('button', { name: 'Mehr laden' });
const apply = (page: Page) =>
  page.getByRole('button', { name: 'Filter anwenden' }).click();
/** Scrolls the list and waits until the view has seen the scroll event. */
const scrollList = async (page: Page, top: number) => {
  await page.locator('.chats-list').evaluate(
    (el, value) =>
      new Promise<void>((done) => {
        el.addEventListener('scrollend', () => done(), { once: true });
        el.scrollTop = value;
        setTimeout(done, 300);
      }),
    top,
  );
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => done(null))),
  );
};
const localInput = (time: number) => {
  const date = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Marks the document so a reload or navigation shows up. */
const mark = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __stay: number }).__stay = 1;
  });
const stayed = (page: Page) =>
  page.evaluate(() => (window as unknown as { __stay?: number }).__stay === 1);

test.describe('chats admin part', () => {
  test.describe.configure({ timeout: 90000 });

  test('lists the seed with detail and offers no chats section without the module', async ({
    page,
  }) => {
    const requests = trackRequests(page);
    await reset(page.request, { seed: true });
    await openChats(page);
    await expect(rows(page)).toHaveCount(10);
    const first = rows(page).first();
    await expect(first).toContainText('KI');
    await expect(first).toContainText('Erfolgreich');
    await expect(first).toContainText('Beispielanfrage 1.1');
    await expect(first).toContainText('2 KI-Anfragen');
    await expect(rows(page).nth(2)).toContainText('Fehlgeschlagen');
    await expect(rows(page).nth(4)).toContainText('Abgebrochen');
    // Latest activity first.
    const times = await page
      .locator('.chats-list time')
      .evaluateAll((items) =>
        items.map((item) => Date.parse(item.getAttribute('datetime')!)),
      );
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    await expect(live(page)).toHaveText('');
    await axe(page);

    // Three requests, six messages: the count is requests, not messages.
    const fourth = rows(page).nth(3);
    await expect(fourth).toContainText('3 KI-Anfragen');
    await rowButton(fourth).click();
    await expect(detail(page)).toBeVisible();
    await expect(
      detail(page).getByRole('heading', { name: 'Gesprächsdetails' }),
    ).toBeFocused();
    await expect(detail(page).getByText('Besucher')).toHaveCount(3);
    await expect(detail(page).getByText('Digitaler Assistent')).toHaveCount(3);
    await expect(
      detail(page).locator('ol').nth(1).getByRole('listitem'),
    ).toHaveCount(3);
    await expect(detail(page)).toContainText('service-team');
    await expect(detail(page)).toContainText('schedule, status');
    await expect(detail(page)).toContainText(
      'Beispielanfrage 4.1: Synthetische Frage zum Dienstplan.',
    );
    await axe(page);
    await page.getByRole('button', { name: 'Details schließen' }).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(rowButton(fourth)).toBeFocused();
    allGet(requests);

    // The shell offers the section where the module is installed ...
    await signIn(page, LIVE, '');
    await expect(page.locator('nav a', { hasText: 'Chats' })).toHaveCount(1);
    // ... and not on an instance without it.
    await signIn(page, KUMA, '');
    await expect(page.locator('nav a', { hasText: 'Status' })).toHaveCount(1);
    await expect(page.locator('nav a', { hasText: 'Chats' })).toHaveCount(0);
  });

  test('combines result, period and text filters, validates locally and pages', async ({
    page,
  }) => {
    const requests = trackRequests(page);
    await reset(page.request, { seed: true, count: 30 });
    await openChats(page);
    await expect(rows(page)).toHaveCount(25);
    await loadMore(page).click();
    await expect(rows(page)).toHaveCount(40);
    const all = await ids(page);
    expect(new Set(all).size).toBe(40);
    await expect(loadMore(page)).toHaveCount(0);

    // A filter change starts again on the first page and drops the old ones.
    await page.getByLabel('Ergebnis').selectOption('error');
    await apply(page);
    await expect(rows(page)).toHaveCount(2);
    await page.getByLabel('Textsuche').fill('Beispielanfrage 3');
    await apply(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Beispielanfrage 3.');
    // Combined with the period: the second error conversation is 4 days old.
    await page.getByLabel('Textsuche').fill('');
    await page.getByLabel('Von').fill(localInput(Date.now() - 86400000));
    await apply(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Beispielanfrage 3.');
    await page.getByLabel('Von').fill('');
    await page.getByLabel('Bis').fill(localInput(Date.now() - 3 * 86400000));
    await apply(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Beispielanfrage 9.');
    // No match.
    await page.getByLabel('Bis').fill('');
    await page.getByLabel('Ergebnis').selectOption('aborted');
    await page.getByLabel('Textsuche').fill('Beispielanfrage 3');
    await apply(page);
    await expect(rows(page)).toHaveCount(0);
    await expect(
      page.getByText('Keine Gespräche für diese Filter.'),
    ).toBeVisible();
    await expect(page.getByText('Noch keine Gespräche vorhanden.')).toHaveCount(
      0,
    );

    // Invalid input is reported locally and sends no request.
    const before = requests.length;
    for (const [q, from, to] of [
      ['x', '', ''],
      ['y'.repeat(101), '', ''],
      ['', '2026-02-02T10:00', '2026-02-01T10:00'],
    ]) {
      await page.getByLabel('Textsuche').fill(q);
      await page.getByLabel('Von').fill(from);
      await page.getByLabel('Bis').fill(to);
      await apply(page);
      await expect(page.getByRole('alert')).toContainText('2 bis 100 Zeichen');
    }
    expect(requests.length).toBe(before);
    // An empty search is no filter.
    await page.getByLabel('Textsuche').fill('  ');
    await page.getByLabel('Von').fill('');
    await page.getByLabel('Bis').fill('');
    await page.getByLabel('Ergebnis').selectOption('');
    await apply(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(25);
    allGet(requests);
  });

  test('works by keyboard: filters, selection, return and banner', async ({
    page,
  }) => {
    await reset(page.request, { seed: true });
    await openChats(page);
    await page.getByLabel('Ergebnis').focus();
    await page.keyboard.type('F');
    await expect(page.getByLabel('Ergebnis')).toHaveValue('error');
    await page.getByLabel('Textsuche').focus();
    await page.keyboard.type('Beispielanfrage');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(2);
    const trigger = rowButton(rows(page).first());
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(
      detail(page).getByRole('heading', { name: 'Gesprächsdetails' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('button', { name: 'Details schließen' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(trigger).toBeFocused();

    // The banner is reached and used by keyboard.
    await page.getByLabel('Ergebnis').selectOption('');
    await page.getByLabel('Textsuche').fill('');
    await apply(page);
    await expect(rows(page)).toHaveCount(10);
    await scrollList(page, 150);
    await record(page.request, { message: 'Per Tastatur übernommen' });
    const banner = page.getByRole('button', { name: '1 neues Gespräch' });
    await expect(banner).toBeVisible();
    await banner.focus();
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(11);
    await expect(rows(page).first()).toContainText('Per Tastatur übernommen');
    await expect(banner).toHaveCount(0);
    // The focus stays in the list instead of falling back to the page.
    await expect(page.locator('.chats-list')).toBeFocused();
  });

  test('shows new and changed conversations live without a reload', async ({
    page,
  }) => {
    const requests = trackRequests(page);
    await reset(page.request, { seed: true });
    await openChats(page);
    await expect(page.getByText('Verbindung: live')).toBeVisible();
    await mark(page);
    await expect(rows(page)).toHaveCount(10);

    const id = await record(page.request, {
      message: 'Live-Gespräch Eins',
      answer: 'Live-Antwort Eins',
    });
    await expect(rows(page).first()).toContainText('Live-Gespräch Eins');
    await expect(rows(page)).toHaveCount(11);
    await expect(rows(page).first()).toContainText('1 KI-Anfrage');
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText('Live-Antwort Eins');
    // The open row is marked by text, not only by colour.
    await expect(rows(page).first()).toContainText('Geöffnet');
    await expect(rows(page).nth(1)).not.toContainText('Geöffnet');

    // A second request of the same conversation updates list and open detail.
    await record(page.request, {
      conversationId: id,
      message: 'Live-Nachfrage Zwei',
      answer: 'Live-Antwort Zwei',
    });
    await expect(detail(page)).toContainText('Live-Antwort Zwei');
    await expect(rows(page).first()).toContainText('2 KI-Anfragen');
    await expect(rows(page)).toHaveCount(11);
    expect(await stayed(page)).toBe(true);
    allGet(requests);
  });

  test('catches up after a dropped live connection and returns to live', async ({
    page,
  }) => {
    await reset(page.request, { seed: true });
    const sockets: WebSocketRoute[] = [];
    let blocked = false;
    await page.routeWebSocket('**/admin/ws', (ws) => {
      if (blocked) return void ws.close();
      ws.connectToServer();
      sockets.push(ws);
    });
    await openChats(page);
    await expect(page.getByText('Verbindung: live')).toBeVisible();
    await mark(page);

    blocked = true;
    for (const ws of sockets.splice(0)) void ws.close();
    await expect(page.getByText(/Keine Live-Verbindung/)).toBeVisible();
    // Created during the outage: the view fetches it by REST after the
    // reconnect, long before the next poll, although `chats` has no snapshot.
    await record(page.request, { message: 'Während der Unterbrechung' });
    blocked = false;
    await expect(rows(page).first()).toContainText(
      'Während der Unterbrechung',
      { timeout: POLL_MS - 5000 },
    );
    await expect(page.getByText('Verbindung: live')).toBeVisible();
    expect(await stayed(page)).toBe(true);

    // While the connection stays down, polling carries the data.
    blocked = true;
    for (const ws of sockets.splice(0)) void ws.close();
    // Default interval on this host.
    await expect(page.getByText(/alle 15 Sekunden/)).toBeVisible();
    await record(page.request, { message: 'Per Polling gefunden' });
    await expect(rows(page).first()).toContainText('Per Polling gefunden', {
      timeout: POLL_WAIT,
    });
    blocked = false;
    await expect(page.getByText('Verbindung: live')).toBeVisible({
      timeout: 40000,
    });
  });

  test('polls without a realtime plugin and stops after leaving the section', async ({
    page,
  }) => {
    await reset(page.request, { seed: true }, POLLING);
    const requests = trackRequests(page);
    await openChats(page, POLLING);
    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByText(/Keine Live-Verbindung/)).toBeVisible();
    await expect(page.getByText(/alle 5 Sekunden/)).toBeVisible();
    await mark(page);
    await record(page.request, { message: 'Nachträglich erzeugt' }, POLLING);
    // The configured interval, not the default of 15 seconds, applies.
    await expect(rows(page).first()).toContainText('Nachträglich erzeugt', {
      timeout: CONFIGURED_POLL_MS + 6000,
    });
    await expect(rows(page)).toHaveCount(11);
    expect(await stayed(page)).toBe(true);
    await axe(page);
    allGet(requests);

    // Leaving the section ends polling and requests.
    // On narrow screens the navigation sits behind the menu button.
    const toggle = page.getByRole('button', { name: 'Navigation' });
    if (await toggle.isVisible()) await toggle.click();
    await page.getByRole('link', { name: 'Startseite' }).click();
    await expect(page.locator('.chats-view')).toHaveCount(0);
    const count = requests.length;
    await page.waitForTimeout(CONFIGURED_POLL_MS * 2 + 3000);
    expect(requests.length).toBe(count);
  });

  test('keeps the reading position and counts new conversations once', async ({
    page,
  }) => {
    await reset(page.request, { count: 60 });
    await openChats(page);
    await page.getByLabel('Ergebnis').selectOption('ok');
    await apply(page);
    await expect(rows(page)).toHaveCount(25);
    await loadMore(page).click();
    await expect(rows(page)).toHaveCount(50);
    await scrollList(page, 700);
    const open = rows(page).nth(30);
    await open.scrollIntoViewIfNeeded();
    const openId = await open.getAttribute('data-chat-id');
    await rowButton(open).click();
    await expect(detail(page)).toBeVisible();
    await rowButton(open).focus();
    const anchorBefore = await open.boundingBox();
    const scrollBefore = await page
      .locator('.chats-list')
      .evaluate((el) => el.scrollTop);
    const idsBefore = await ids(page);
    expect(scrollBefore).toBeGreaterThan(0);

    const first = await record(page.request, { message: 'Neu Eins' });
    await expect(
      page.getByRole('button', { name: '1 neues Gespräch' }),
    ).toBeVisible();
    await record(page.request, { message: 'Neu Zwei' });
    await expect(
      page.getByRole('button', { name: '2 neue Gespräche' }),
    ).toBeVisible();
    // The same conversation again and one that does not match the filter.
    await record(page.request, {
      conversationId: first,
      message: 'Neu Eins b',
    });
    await record(page.request, { result: 'error', message: 'Passt nicht' });
    await expect(live(page)).toHaveText('2 neue Gespräche');
    await page.waitForTimeout(800);
    await expect(
      page.getByRole('button', { name: /neue Gespräche/ }),
    ).toHaveText('2 neue Gespräche');

    // Nothing moved: rows, scroll position, focus and detail stay.
    expect((await ids(page)).slice(0, idsBefore.length)).toEqual(idsBefore);
    expect(
      await page.locator('.chats-list').evaluate((el) => el.scrollTop),
    ).toBe(scrollBefore);
    const anchorAfter = await open.boundingBox();
    expect(anchorAfter?.y).toBeCloseTo(anchorBefore!.y, 0);
    await expect(rowButton(open)).toBeFocused();
    await expect(detail(page)).toBeVisible();

    // An update that leaves the filter is reconciled.
    const leaving = idsBefore[40]!;
    await record(page.request, {
      conversationId: leaving,
      result: 'error',
      message: 'Jetzt fehlgeschlagen',
    });
    await expect(page.locator(`[data-chat-id="${leaving}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-chat-id="${openId}"]`)).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: /neue Gespräche/ }),
    ).toHaveText('2 neue Gespräche');

    // The banner takes them over.
    await page.getByRole('button', { name: '2 neue Gespräche' }).click();
    await expect(
      page.getByRole('button', { name: /neue Gespräche/ }),
    ).toHaveCount(0);
    await expect(rows(page).first()).toContainText('Neu Eins');
    await expect(rows(page).first()).toContainText('2 KI-Anfragen');
    await expect(rows(page).nth(1)).toContainText('Neu Zwei');
    // No gaps and no duplicates up to the end: 60 + 2 new - 1 changed.
    while (await loadMore(page).count()) {
      const before = (await ids(page)).length;
      await loadMore(page).click();
      await expect
        .poll(async () => (await ids(page)).length)
        .toBeGreaterThan(before);
    }
    const final = await ids(page);
    expect(final).toHaveLength(61);
    expect(new Set(final).size).toBe(61);
    expect(final).not.toContain(leaving);
  });

  test('covers loading, empty, metadata, 404, 503 and network failures', async ({
    page,
  }) => {
    // Loading: the list answers late.
    await reset(page.request, {});
    await page.route(listUrl, async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue().catch(() => {});
    });
    await signIn(page);
    await expect(page.getByText('Gespräche werden geladen')).toBeVisible();
    // Empty database.
    await expect(
      page.getByText('Noch keine Gespräche vorhanden.'),
    ).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await page.unroute(listUrl);

    // Metadata only: no message text is stored.
    await reset(page.request, { metadata: true });
    await record(page.request, { message: 'Darf nie sichtbar sein' });
    await signIn(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText(
      'Keine Textvorschau vorhanden',
    );
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText('Nur Metadaten');
    await expect(detail(page)).toContainText(
      'Keine gespeicherten Nachrichten.',
    );
    await expect(page.locator('body')).not.toContainText(
      'Darf nie sichtbar sein',
    );
    await axe(page);

    // A conversation without messages or request events.
    await page.route(detailUrl, (route) =>
      route.fulfill({
        json: {
          id: 'empty',
          source: 'ai',
          status: 'ok',
          startedAt: new Date().toISOString(),
          lastActivityAt: new Date().toISOString(),
          contentStored: true,
          messages: [],
          events: [],
        },
      }),
    );
    await page.getByRole('button', { name: 'Details schließen' }).click();
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText(
      'Keine gespeicherten Nachrichten.',
    );
    await expect(detail(page)).toContainText(
      'Keine Anfrageereignisse vorhanden.',
    );
    await page.unroute(detailUrl);

    // Detail 404.
    await page.route(detailUrl, (route) =>
      route.fulfill({ status: 404, json: { error: 'nicht gefunden' } }),
    );
    await page.getByRole('button', { name: 'Details schließen' }).click();
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText('nicht gefunden');
    await page.unroute(detailUrl);
    await page.getByRole('button', { name: 'Details schließen' }).click();
  });

  for (const failure of ['503', 'network'] as const) {
    test(`reports ${failure} failures, keeps loaded data as outdated and recovers`, async ({
      page,
    }) => {
      await reset(page.request, { seed: true });
      let broken = true;
      await page.route(listUrl, (route) => {
        if (!broken) return route.fallback();
        return failure === '503'
          ? route.fulfill({ status: 503, json: { error: 'unavailable' } })
          : route.abort('internetdisconnected');
      });
      await signIn(page);
      const hint =
        failure === '503'
          ? /Gesprächsspeicher ist nicht verfügbar oder nicht eingerichtet/
          : /Netzwerk offline/;
      await expect(page.getByText(hint)).toBeVisible();
      // A missing store is not an empty database.
      await expect(
        page.getByText('Noch keine Gespräche vorhanden.'),
      ).toHaveCount(0);
      await axe(page);
      broken = false;
      await page.getByRole('button', { name: 'Wiederholen' }).click();
      await expect(rows(page)).toHaveCount(10);
      await expect(page.getByText(hint)).toHaveCount(0);

      // With loaded data the list stays and is marked outdated.
      broken = true;
      await record(page.request, { message: 'Während des Ausfalls' });
      await expect(page.getByText(hint)).toBeVisible();
      await expect(
        page.getByText('Bereits geladene Daten sind veraltet.'),
      ).toBeVisible();
      await expect(rows(page)).toHaveCount(10);
      broken = false;
      await page.getByRole('button', { name: 'Wiederholen' }).click();
      await expect(rows(page)).toHaveCount(11);
      await expect(page.getByText(hint)).toHaveCount(0);
    });
  }

  test('shows hostile content as plain text only', async ({ page }) => {
    const requests = trackRequests(page);
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await reset(page.request, {});
    const script = '<script>window.__pwned = 1</script>';
    const image = '<img src=x onerror="window.__pwned = 2">';
    const links =
      '[Klick](javascript:window.__pwned=3) [Daten](data:text/html,<script>window.__pwned=4</script>) https://example.invalid/a';
    await record(page.request, {
      message: script,
      answer: `${image} ${links}`,
      sourceIds: ['<b onmouseover="window.__pwned=5">quelle</b>'],
    });
    await openChats(page);
    await expect(rows(page).first()).toContainText(script);
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText(image);
    await expect(detail(page)).toContainText('javascript:window.__pwned=3');
    await expect(detail(page)).toContainText('data:text/html');
    await expect(detail(page)).toContainText(
      '<b onmouseover="window.__pwned=5">quelle</b>',
    );
    // No element came out of the text and nothing is a link.
    await expect(
      page.locator(
        '.chats-view script, .chats-view img, .chats-view b, .chats-view a',
      ),
    ).toHaveCount(0);
    await page.locator('.chats-detail').hover();
    expect(
      await page.evaluate(
        () => (window as unknown as { __pwned?: number }).__pwned,
      ),
    ).toBeUndefined();
    expect(dialogs).toEqual([]);
    // The view reads only; it offers no write action.
    await expect(page.locator('.chats-view form')).toHaveCount(1);
    await expect(page.locator('.chats-view button[type="submit"]')).toHaveCount(
      1,
    );
    allGet(requests);
    expect(
      await page.evaluate(() => localStorage.length + sessionStorage.length),
    ).toBe(0);
  });

  test('follows the instance language with matching time formats', async ({
    page,
  }) => {
    await reset(page.request, { seed: true });
    const locales = [
      ['de-Sie', 'Mehr laden', 'Ergebnis'],
      ['de-Du', 'Mehr laden', 'Ergebnis'],
      ['en', 'Load more', 'Result'],
    ] as const;
    for (const [locale, , status] of locales) {
      await page.route('**/admin/client-config.json', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), locale },
        });
      });
      await signIn(page);
      await expect(page.getByLabel(status)).toBeVisible();
      await expect(rows(page)).toHaveCount(10);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Chats' }),
      ).toBeVisible();
      if (locale === 'en') {
        await expect(rows(page).first()).toContainText('AI requests');
        await expect(rows(page).nth(2)).toContainText('Failed');
        await expect(
          page.getByText(/Connection: live|Connecting/),
        ).toBeVisible();
      } else {
        await expect(rows(page).first()).toContainText('KI-Anfragen');
      }
      const time = page.locator('.chats-list time').first();
      const stamp = await time.getAttribute('datetime');
      const expected = await page.evaluate(
        ([value, tag]) => new Date(value!).toLocaleString(tag!),
        [stamp, intlLocale(locale)],
      );
      await expect(time).toHaveText(expected);
      await expect(page.locator('html')).toHaveAttribute(
        'lang',
        locale === 'en' ? 'en' : 'de',
      );
      await page.unroute('**/admin/client-config.json');
    }
  });

  test('stays usable at 320 px with long content in light and dark', async ({
    page,
  }, info) => {
    await reset(page.request, { seed: true });
    await record(page.request, {
      message: `Lang ${'x'.repeat(260)} und ${'https://example.invalid/'.repeat(8)}`,
      answer: 'y'.repeat(300),
      sourceIds: ['quelle-' + 'z'.repeat(140)],
    });
    await page.setViewportSize({ width: 320, height: 760 });
    await openChats(page);
    await rowButton(rows(page).first()).click();
    await expect(detail(page)).toContainText('quelle-zzz');
    expect(await noOverflow(page)).toBe(true);
    await axe(page);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      expect(await noOverflow(page)).toBe(true);
      await axe(page);
      await attach(page, info, `320-${scheme}`);
    }
  });

  test('renders light and dark with enough contrast and records screenshots', async ({
    page,
  }, info) => {
    await reset(page.request, { seed: true });
    await openChats(page);
    await rowButton(rows(page).nth(3)).click();
    await expect(detail(page)).toContainText('Beispielantwort');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect(page.locator('html')).toHaveCSS(
        'color-scheme',
        scheme === 'dark' ? 'dark' : 'light',
      );
      await axe(page);
      expect(await noOverflow(page)).toBe(true);
      await attach(page, info, `${info.project.name}-${scheme}`);
    }
    // Error and metadata states in dark as well.
    await page.route(listUrl, (route) =>
      route.fulfill({ status: 503, json: { error: 'unavailable' } }),
    );
    await page.getByRole('button', { name: 'Filter anwenden' }).click();
    await expect(page.getByText(/Gesprächsspeicher/)).toBeVisible();
    await axe(page);
    await attach(page, info, `${info.project.name}-dark-error`);
  });
});

/** Screenshot as a test artefact for the UI and UX review. */
async function attach(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`admin-chats-${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(`admin-chats-${name}`, {
    path,
    contentType: 'image/png',
  });
}
