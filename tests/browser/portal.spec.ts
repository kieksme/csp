import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
test('serves every module, filters FAQ, downloads vCard and streams chat', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    (window as any).__analytics = [];
    window.addEventListener('csp:analytics', (e) =>
      (window as any).__analytics.push((e as CustomEvent).detail),
    );
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.site-header')).toHaveCSS('display', 'flex');
  await expect(page.locator('.contact-grid')).toHaveCSS('display', 'grid');
  await expect(page.locator('.duty-greeting')).toContainText(
    'Hallo, mein Name ist Lena Beispiel.',
  );
  await expect(
    page.getByRole('link', { name: 'Jetzt anrufen' }),
  ).toHaveAttribute('href', 'tel:+49000000000');
  await expect(
    page.getByText('Lena Beispiel im Dienst', { exact: false }),
  ).toBeVisible();
  await expect(
    page.locator('#status .monitor').filter({ hasText: 'Cloud-Infrastruktur' }),
  ).toBeVisible();
  await page.locator('#faq-search').fill('Ticket');
  await expect(page.locator('#faq details')).toHaveCount(1);
  await page.locator('#faq summary').click();
  await expect(page.locator('#faq .markdown')).toContainText('Fehlermeldung');
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__analytics.map((e: any) => e.event)),
    )
    .toContain('FAQ_OPEN');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Kontakt speichern' }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('contact.vcf');
  expect(await page.evaluate(() => (window as any).__analytics)).toContainEqual(
    { event: 'CONTACT_CLICK', meta: { channel: 'vcard' } },
  );
  await page.locator('#chat-input').fill('Was mache ich bei einer Störung?');
  await page.getByRole('button', { name: 'Frage senden' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__analytics.map((e: any) => e.event)),
    )
    .toContain('CHAT_MESSAGE_SENT');
  await expect(page.locator('.chat-history')).toContainText(
    'synthetische Demo-Antwort',
  );
  await expect(
    page.getByRole('button', { name: 'Frage senden' }),
  ).toBeDisabled(); // Empty input after a completed answer.
  await page.getByRole('button', { name: 'Dunkles Design aktivieren' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Helles Design aktivieren' }).click();
  await page.locator('#faq-search').fill('');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `test-results/portal-${info.project.name}.png`,
    fullPage: true,
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test('highlights the hotline number and keeps the call link usable at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');

  const card = page.locator('.call-card');
  const label = card.locator('p');
  const number = card.locator('.hotline-number');
  const icon = card.locator('svg');
  const call = card.getByRole('link', { name: 'Jetzt anrufen' });

  await expect(number).toBeVisible();
  await expect(number).toHaveText('+49 000 000000');
  const fontSize = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  expect(await number.evaluate(fontSize)).toBeGreaterThan(
    await label.evaluate(fontSize),
  );
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(call).toBeVisible();
  await expect(call).toHaveAttribute('href', 'tel:+49000000000');
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );

  await call.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(call).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(call).toBeFocused();
});
test('keeps static contact and help offline without presenting cached live data', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  await page.reload();
  await expect(
    page.locator('#status .monitor').filter({ hasText: 'Cloud-Infrastruktur' }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Jetzt anrufen' })).toBeVisible();
  await expect(page.locator('.offline-bar')).toContainText('Offline');
  await expect(page.locator('#status')).toContainText(
    'Verbindung unterbrochen',
  );
  await expect(page.locator('#status')).not.toContainText('Verfügbar');
  await page.locator('#faq-search').fill('dringenden');
  await expect(page.locator('#faq details')).toHaveCount(1);
  await context.setOffline(false);
});
test('isolates a second brand and removed plugins', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174');
  await expect(
    page.getByRole('heading', { name: 'Gute Hilfe. Klare Wege.' }),
  ).toBeVisible();
  await expect(page.locator('#alerts')).toHaveCount(0);
  await expect(page.locator('#team')).toHaveCount(0);
  await expect(page.locator('#status')).toHaveCount(0);
  await page.locator('#chat-input').fill('Hilfe');
  await page.getByRole('button', { name: 'Frage senden' }).click();
  await expect(page.locator('.chat-history')).toContainText(
    'synthetische Demo-Antwort',
  );
  const response = await page.request.get(
    'http://127.0.0.1:3002/api/v1/alerts',
  );
  expect(response.status()).toBe(404);
});
test('shows the 90-day history band per monitor', async ({ page }) => {
  await page.goto('/');
  const monitor = page
    .locator('#status .monitor')
    .filter({ hasText: 'Kundenportal' });
  const band = monitor.locator('.monitor-history');
  await expect(band).toHaveCount(1);
  await expect(band).toHaveAttribute(
    'aria-label',
    /Verlauf der letzten 90 Tage/,
  );
  await expect(band.locator('[data-status]')).toHaveCount(90);
  await expect(
    band.locator('[data-status="outage"], [data-status="partial"]').first(),
  ).toBeAttached();
  await expect(monitor).toContainText('vor 90 Tagen');
  await expect(monitor).toContainText('Heute');
  await expect(monitor).toContainText('% / 24 h');
});
test('shows the 24-hour strip for the demo monitors', async ({ page }) => {
  await page.goto('/');
  const strip = (name: string) =>
    page
      .locator('#status .monitor')
      .filter({ hasText: name })
      .locator('.monitor-hours');
  const portal = strip('Kundenportal');
  await expect(portal.locator('.monitor-hour')).toHaveCount(24);
  await expect(portal.locator('[data-status]')).toHaveCount(24);
  await expect(portal).toHaveAttribute(
    'aria-label',
    /Verlauf der letzten 24 Stunden/,
  );
  await expect(portal.locator('[data-status="down"]').first()).toBeAttached();
  await expect(
    strip('Cloud-Infrastruktur').locator('[data-status="maintenance"]').first(),
  ).toBeAttached();
  await expect(
    strip('Support & Tickets').locator('[data-status]:not([data-status="up"])'),
  ).toHaveCount(0);
});
for (const size of [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
]) {
  test(`24-hour strip does not overflow at ${size.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    const monitors = page.locator('#status .monitor');
    await expect(monitors.first().locator('.monitor-hours')).toBeVisible();
    for (const monitor of await monitors.all()) {
      const fits = await monitor.evaluate(
        (el) => el.scrollWidth <= el.clientWidth,
      );
      expect(fits).toBe(true);
    }
  });
}
const kundenportal = (page: Page) =>
  page.locator('#status .monitor').filter({ hasText: 'Kundenportal' });
test('shows a tooltip with name, date and status on a day bar', async ({
  page,
}) => {
  await page.goto('/');
  // Late data above the status section would shift the segment under the pointer.
  await page.waitForLoadState('networkidle');
  const day = kundenportal(page).locator('.monitor-day').nth(10);
  await expect(day).not.toHaveAttribute('title');
  await day.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Kundenportal');
  await expect(tip).toContainText(/\d{4}/);
  await expect(tip).toContainText(/Störung|Ausfall|keine Daten/);
  await expect(tip.locator('[data-status]')).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
});
test('shows a tooltip with time and outage on an hour segment', async ({
  page,
}) => {
  await page.goto('/');
  // Late data above the status section would shift the segment under the pointer.
  await page.waitForLoadState('networkidle');
  const hour = kundenportal(page).locator('.monitor-hour[data-status="down"]');
  await expect(hour.first()).not.toHaveAttribute('title');
  await hour.first().hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('Kundenportal');
  await expect(tip).toContainText('UTC: Ausfall');
  await expect(tip).toContainText(/\d{1,2}:\d{2}/);
});
test('opens the tooltip by keyboard focus and closes it with Escape', async ({
  page,
}) => {
  await page.goto('/');
  // Late data above the status section would shift the segment under the pointer.
  await page.waitForLoadState('networkidle');
  const band = kundenportal(page).locator('.monitor-hours');
  await expect(band).toHaveAttribute(
    'aria-label',
    /Verlauf der letzten 24 Stunden/,
  );
  const hour = band.locator('.monitor-hour').first();
  await hour.focus();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  const id = await tip.getAttribute('id');
  await expect(hour).toHaveAttribute('aria-describedby', id!);
  await page.keyboard.press('Tab');
  await expect(page.locator('.monitor-hour:focus')).toHaveCount(1);
  await expect(page.getByRole('tooltip')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});
test('keeps the tooltip at its segment when the page scrolls', async ({
  page,
}) => {
  await page.goto('/');
  // Late data above the status section would shift the segment under the pointer.
  await page.waitForLoadState('networkidle');
  const day = kundenportal(page).locator('.monitor-day').nth(5);
  await day.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 40));
  const seg = (await day.boundingBox())!;
  await expect
    .poll(async () => {
      const box = (await page.getByRole('tooltip').boundingBox())!;
      return Math.abs(seg.y - (box.y + box.height));
    })
    .toBeLessThanOrEqual(12);
});
test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('opens the tooltip on tap and closes it on tap outside', async ({
    page,
  }) => {
    await page.goto('/');
    // Late data above the status section would shift the segment under the pointer.
    await page.waitForLoadState('networkidle');
    await kundenportal(page).locator('.monitor-day').nth(5).tap();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.locator('h1').first().tap();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});
for (const size of [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
]) {
  test(`tooltip stays in the viewport at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    // Late data above the status section would shift the segment under the pointer.
    await page.waitForLoadState('networkidle');
    const monitor = kundenportal(page);
    for (const sel of ['.monitor-day', '.monitor-hour']) {
      for (const point of [
        monitor.locator(sel).first(),
        monitor.locator(sel).last(),
      ]) {
        await point.scrollIntoViewIfNeeded();
        await point.focus();
        const box = await page.getByRole('tooltip').boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
        // The tooltip sits next to its segment (above, or below at the edge).
        const seg = (await point.boundingBox())!;
        const gap = Math.min(
          Math.abs(seg.y - (box!.y + box!.height)),
          Math.abs(box!.y - (seg.y + seg.height)),
        );
        expect(gap).toBeLessThanOrEqual(12);
        const fits = await monitor.evaluate(
          (el) => el.scrollWidth <= el.clientWidth,
        );
        expect(fits).toBe(true);
      }
    }
  });
}
test('renders a monitor without history without a band', async ({ page }) => {
  await page.route('**/api/v1/status', (route) =>
    route.fulfill({
      json: {
        data: {
          monitors: [
            { id: 'a', name: 'Test Service', status: 'up', uptime: 1 },
          ],
          url: 'https://status.example.invalid',
        },
        stale: false,
        updatedAt: '2026-10-06T10:00:00Z',
      },
    }),
  );
  await page.goto('/');
  const monitor = page.locator('#status .monitor');
  await expect(monitor).toContainText('Test Service');
  await expect(monitor).toContainText('% / 24 h');
  await expect(monitor.getByRole('img')).toHaveCount(0);
  await expect(monitor.locator('.monitor-hours')).toHaveCount(0);
});
test('marks a failed live source and keeps hotline available', async ({
  page,
}) => {
  await page.route('**/api/v1/status', (route) =>
    route.fulfill({
      json: {
        data: {
          monitors: [{ id: 'a', name: 'Test Service', status: 'up' }],
          url: 'https://status.example.invalid',
        },
        stale: true,
        updatedAt: '2026-10-06T10:00:00Z',
        error: 'Provider ausgefallen',
      },
    }),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#status')).toContainText(
    'Letzter bekannter Zustand',
  );
  await expect(page.locator('#status')).toContainText('Provider ausgefallen');
  await expect(page.locator('#status .dot')).not.toHaveClass(
    /(?:^|\s)up(?:\s|$)/,
  );
  await expect(page.getByRole('link', { name: 'Jetzt anrufen' })).toBeVisible();
});

test('supports keyboard navigation and accessible light/dark themes', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('Cloud-Infrastruktur');
  await expect(page.locator('#chat-input')).toBeFocused();
  const skipLink = page.getByRole('link', { name: 'Zum Inhalt springen' });
  for (let step = 0; step < 20; step++) {
    await page.keyboard.press('Shift+Tab');
    if (await skipLink.evaluate((link) => link.matches(':focus'))) break;
  }
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  for (const dark of [false, true]) {
    if (dark)
      await page
        .getByRole('button', { name: 'Dunkles Design aktivieren' })
        .click();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        targets: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  }
});

test('shows the duty portrait and one working question field in the header', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.portal-identity')).toHaveCount(0);
  await expect(page.locator('.duty-greeting')).toContainText('Lena Beispiel');
  await expect(page.locator('.hero')).toContainText(
    'Jetzt im Dienst · Für Sie zuständig',
  );
  await expect(page.locator('.duty-portrait img')).toHaveAttribute(
    'src',
    '/team/lena-example.png',
  );
  await expect(page.locator('.duty-portrait img')).toBeVisible();
  await expect(page.locator('.hero h1')).toContainText('Lena Beispiel');
  await expect(page.locator('.duty-frame')).toHaveCSS(
    'border-radius',
    '9999px',
  );
  await expect(page.locator('.hero #chat-input')).toBeVisible();
  await expect(page.locator('#chat-input')).toHaveCount(1);
  await expect(page.locator('.hero')).toContainText('Digitaler Assistent');
});

test('shows the next shift, unknown schedule and stale data without claiming duty', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-10-08T12:00:00Z') });
  let shifts = [
    {
      userId: 'demo-noah',
      name: 'Noah Muster',
      start: '2026-10-09T06:00:00Z',
      end: '2026-10-09T14:00:00Z',
    },
  ];
  let stale = false;
  await page.route('**/api/v1/schedule', (route) =>
    route.fulfill({
      json: {
        data: { timezone: 'Europe/Berlin', shifts },
        stale,
        updatedAt: '2026-10-08T12:00:00Z',
      },
    }),
  );
  await page.goto('/');
  await expect(page.locator('.duty-greeting')).toHaveText(
    'Derzeit hat niemand Schicht.',
  );
  await expect(page.locator('.hero')).toContainText(
    'Ab morgen um 8 Uhr sind wir wieder für Sie da.',
  );
  await expect(page.locator('.duty-portrait')).toHaveCount(0);
  shifts = [
    {
      ...shifts[0],
      start: '2026-10-10T06:00:00Z',
      end: '2026-10-10T14:00:00Z',
    },
  ];
  await page.reload();
  await expect(page.locator('.hero')).toContainText('Ab übermorgen um 8 Uhr');
  shifts = [];
  await page.reload();
  await expect(page.locator('.hero')).toContainText(
    'Der nächste Schichtbeginn ist noch nicht bekannt.',
  );
  stale = true;
  await page.reload();
  await expect(page.locator('.duty-greeting')).toHaveText(
    'Erreichbarkeit derzeit nicht bestätigt.',
  );
  await expect(page.locator('.portal-identity')).toHaveCount(0);
  await expect(page.locator('.hero')).not.toContainText(
    'Derzeit hat niemand Schicht.',
  );
});

test('changes duty at the shift boundary without reloading', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-10-08T12:00:00Z') });
  await page.route('**/api/v1/schedule', (route) =>
    route.fulfill({
      json: {
        data: {
          timezone: 'Europe/Berlin',
          shifts: [
            {
              userId: 'demo-lena',
              name: 'Lena Beispiel',
              start: '2026-10-08T11:00:00Z',
              end: '2026-10-08T12:00:05Z',
            },
            {
              userId: 'demo-noah',
              name: 'Noah Muster',
              start: '2026-10-08T12:00:05Z',
              end: '2026-10-08T13:00:00Z',
            },
          ],
        },
        stale: false,
        updatedAt: '2026-10-08T12:00:00Z',
      },
    }),
  );
  await page.goto('/');
  await expect(page.locator('.portal-identity')).toHaveCount(0);
  await expect(page.locator('.duty-greeting')).toContainText('Lena Beispiel');
  await page.clock.fastForward(6000);
  await expect(page.locator('.duty-greeting')).toContainText('Noah Muster');
  await expect(page.locator('.duty-portrait img')).toHaveAttribute(
    'src',
    '/team/noah-example.png',
  );
});

test('keeps each streamed reply sender and safe ticket links across a shift change', async ({
  page,
}) => {
  let turn = 0;
  await page.route('**/api/v1/chat', async (route) => {
    const current = turn++;
    const name = current === 0 ? 'Lena Beispiel' : 'Noah Muster';
    const href = `https://tickets.example.invalid/support/${current}`;
    const events = [
      ['responder', { name, role: 'on-duty' }],
      [
        'sources',
        [
          { id: 'ticket:0', title: 'Support-Anfrage', href },
          { id: 'ticket:bad', title: 'Unsafe', href: 'javascript:alert(1)' },
        ],
      ],
      [
        'delta',
        { text: 'Ich helfe Ihnen. Bitte erstellen Sie eine Anfrage: [ticket:' },
      ],
      ['delta', { text: '0]. [invented:9] <script>alert(1)</script>' }],
      ['done', {}],
    ];
    await route.fulfill({
      contentType: 'text/event-stream',
      body: events
        .map(
          ([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
        )
        .join(''),
    });
  });
  await page.goto('/');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page
        .getByRole('button', { name: 'Dunkles Design aktivieren' })
        .click();
    await page
      .locator('#chat-input')
      .fill('Ich kann meine E-Mails nicht lesen');
    await page.locator('#chat-input').press('Enter');
    const reply = page.locator('.chat-history .assistant').last();
    await expect(reply).toContainText(
      `Digitaler Assistent von ${theme === 'light' ? 'Lena Beispiel' : 'Noah Muster'}`,
    );
    await expect(
      reply.getByRole('link', {
        name: 'Support-Ticket erstellen',
        exact: true,
      }),
    ).toHaveAttribute(
      'href',
      `https://tickets.example.invalid/support/${theme === 'light' ? 0 : 1}`,
    );
    await expect(reply).not.toContainText('[ticket:0]');
    await expect(reply).not.toContainText('[invented:9]');
    await expect(reply.locator('script')).toHaveCount(0);
    await expect(reply.locator('a[href^="javascript:"]')).toHaveCount(0);
  }
  const first = page.locator('.chat-history .assistant').first();
  await expect(first).toContainText('Digitaler Assistent von Lena Beispiel');
  await expect(
    first.getByRole('link', { name: 'Support-Ticket erstellen', exact: true }),
  ).toHaveAttribute('href', 'https://tickets.example.invalid/support/0');
});

test('collapses reference sources per reply and toggles them by click and keyboard', async ({
  page,
}) => {
  let turn = 0;
  await page.route('**/api/v1/chat', async (route) => {
    const current = turn++;
    const events = [
      ['responder', { name: 'Lena Beispiel', role: 'on-duty' }],
      [
        'sources',
        [
          {
            id: 'a',
            title: `Handbuch ${current}`,
            href: `https://docs.example.invalid/${current}`,
          },
          { id: 'b', title: 'Unsafe', href: 'javascript:alert(1)' },
          {
            id: 'c',
            title: 'Alte Seite',
            href: 'https://docs.example.invalid/old',
            stale: true,
          },
        ],
      ],
      ['delta', { text: 'Antwort.' }],
      ['done', {}],
    ];
    await route.fulfill({
      contentType: 'text/event-stream',
      body: events
        .map(
          ([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
        )
        .join(''),
    });
  });
  await page.goto('/');
  for (const question of ['Erste Frage', 'Zweite Frage']) {
    await page.locator('#chat-input').fill(question);
    await page.locator('#chat-input').press('Enter');
    await expect(page.locator('.chat-history details.sources')).toHaveCount(
      question === 'Erste Frage' ? 1 : 2,
    );
  }
  const [first, second] = await page.locator('.chat-history .assistant').all();
  const firstSources = first.locator('details.sources');
  const secondSources = second.locator('details.sources');
  await expect(firstSources).not.toHaveAttribute('open', '');
  await expect(first.getByText('Referenzquellen (3)')).toBeVisible();
  await expect(first.getByRole('link', { name: 'Handbuch 0' })).toBeHidden();

  await first.getByText('Referenzquellen (3)').click();
  await expect(firstSources).toHaveAttribute('open', '');
  await expect(first.getByRole('link', { name: 'Handbuch 0' })).toHaveAttribute(
    'href',
    'https://docs.example.invalid/0',
  );
  await expect(first.getByText('Unsafe')).toBeVisible();
  await expect(first.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(first.locator('a', { hasText: 'Unsafe' })).toHaveCount(0);
  await expect(firstSources).toContainText('Alte Seite (veraltet)');
  await expect(secondSources).not.toHaveAttribute('open', '');

  await first.getByText('Referenzquellen (3)').click();
  await expect(firstSources).not.toHaveAttribute('open', '');

  const summary = secondSources.locator('summary');
  await summary.focus();
  await summary.press('Enter');
  await expect(secondSources).toHaveAttribute('open', '');
  await summary.press('Space');
  await expect(secondSources).not.toHaveAttribute('open', '');
  await expect(firstSources).not.toHaveAttribute('open', '');
});

test('shows no source block for replies without sources', async ({ page }) => {
  await page.route('**/api/v1/chat', async (route) => {
    await route.fulfill({
      contentType: 'text/event-stream',
      body: 'event: delta\ndata: {"text":"Antwort."}\n\nevent: done\ndata: {}\n\n',
    });
  });
  await page.goto('/');
  await page.locator('#chat-input').fill('Frage');
  await page.locator('#chat-input').press('Enter');
  await expect(page.locator('.chat-history .assistant').last()).toContainText(
    'Antwort.',
  );
  await expect(page.locator('details.sources')).toHaveCount(0);
});

// Stub of the WebMCP entry point that records registered tools on window.
const webMcpStub = () => {
  const tools = new Map<string, { execute: (a: object) => Promise<unknown> }>();
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: {
      registerTool(
        tool: { name: string; execute: never },
        o?: { signal?: AbortSignal },
      ) {
        tools.set(tool.name, tool);
        o?.signal?.addEventListener('abort', () => tools.delete(tool.name));
        return Promise.resolve();
      },
    },
  });
  (window as unknown as { __tools: typeof tools }).__tools = tools;
};
const toolNames = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    [
      ...(
        window as unknown as { __tools: Map<string, unknown> }
      ).__tools.keys(),
    ].sort(),
  );

test('registers WebMCP tools for every plugin and answers with live demo data', async ({
  page,
}) => {
  await page.addInitScript(webMcpStub);
  await page.goto('/');
  await expect
    .poll(() => toolNames(page))
    .toEqual([
      'chat_ask',
      'contact_get_hotline',
      'content_list_processes',
      'content_list_ticket_templates',
      'content_search_faq',
      'kuma_get_status',
      'portal_get_info',
      'signl4_get_on_duty',
      'signl4_get_shift_schedule',
      'signl4_get_vcard',
      'signl4_list_alerts',
      'signl4_list_team',
    ]);
  const onDuty = await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __tools: Map<
          string,
          { execute: (a: object) => Promise<{ content: { text: string }[] }> }
        >;
      }
    ).__tools;
    return JSON.parse(
      (await tools.get('signl4_get_on_duty')!.execute({})).content[0].text,
    );
  });
  expect(onDuty.confirmed).toBe(true);
  expect(onDuty.onDuty[0].name).toBe('Lena Beispiel');
});

test('registers only the tools of installed plugins on a second brand', async ({
  page,
}) => {
  await page.addInitScript(webMcpStub);
  await page.goto('http://127.0.0.1:4174');
  await expect
    .poll(() => toolNames(page))
    .toEqual([
      'chat_ask',
      'contact_get_hotline',
      'content_list_processes',
      'content_list_ticket_templates',
      'content_search_faq',
      'portal_get_info',
    ]);
});

test('runs normally without WebMCP support', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.duty-greeting')).toContainText('Lena Beispiel');
  expect(errors).toEqual([]);
});

test('failed chat requests do not emit successful message or reply events', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__analytics = [];
    window.addEventListener('csp:analytics', (e) =>
      (window as any).__analytics.push((e as CustomEvent).detail.event),
    );
  });
  await page.route('**/api/v1/chat', (route) =>
    route.fulfill({ status: 503, body: '{}' }),
  );
  await page.goto('/');
  await page.locator('#chat-input').fill('Private content');
  await page.getByRole('button', { name: 'Frage senden' }).click();
  await expect(page.locator('.chat-error')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__analytics)).not.toContain(
    'CHAT_MESSAGE_SENT',
  );
  expect(await page.evaluate(() => (window as any).__analytics)).not.toContain(
    'CHAT_REPLY_RECEIVED',
  );
});
