import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const supportUrl =
  process.env.CSP_BROWSER_SUPPORT_URL ?? 'http://127.0.0.1:4176';
const conversationsUrl =
  (process.env.CSP_BROWSER_SUPPORT_API ?? 'http://127.0.0.1:3017') +
  '/api/v1/conversations';
test('takes over a persisted chat, replies as Lena, releases and closes it', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    (window as any).__analytics = [];
    window.addEventListener('csp:analytics', (e) =>
      (window as any).__analytics.push((e as CustomEvent).detail.event),
    );
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const existing = await (await page.request.get(conversationsUrl)).json();
  for (const c of existing)
    if (c.status !== 'closed') {
      if (c.status === 'bot')
        await page.request.post(`${conversationsUrl}/${c.id}/demo`, {
          data: { action: 'take' },
        });
      await page.request.post(`${conversationsUrl}/${c.id}/demo`, {
        data: { action: 'close' },
      });
    }
  await page.goto(supportUrl);
  if (existing.length)
    await page
      .getByRole('button', { name: 'Neuen Chat starten', exact: true })
      .click();
  await page
    .locator('#support-chat-input')
    .fill('Bitte helfen Sie bei einer Störung.');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(page.locator('.chat-history')).toContainText(
    'synthetische Demo-Antwort',
  );
  await expect(
    page.getByRole('button', {
      name: 'Ich möchte mit einer echten Person sprechen',
      exact: true,
    }),
  ).toBeEnabled();
  await expect(page.locator('.chat-notice')).toHaveText(
    'Synthetische Demo · keine Weiterleitung an den Support.',
  );
  await page
    .getByRole('button', { name: 'Lena übernimmt', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Lena Demo · Support' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Lena antwortet', exact: true })
    .click();
  await expect(page.locator('.chat-history')).toContainText(
    'Hallo, ich bin Lena vom Support.',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).__analytics.filter(
            (e: string) => e === 'CHAT_REPLY_RECEIVED',
          ).length,
      ),
    )
    .toBe(2);
  await page.reload();
  expect(await page.evaluate(() => (window as any).__analytics)).not.toContain(
    'CHAT_REPLY_RECEIVED',
  );
  await expect(page.locator('.chat-history')).toContainText(
    'Hallo, ich bin Lena vom Support.',
  );
  await expect(
    page.getByRole('status').filter({ hasText: 'Lena Demo · Support' }),
  ).toBeVisible();
  await page.screenshot({
    path: `test-results/support-light-${info.project.name}.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Dunkles Design aktivieren' }).click();
  await page.screenshot({
    path: `test-results/support-dark-${info.project.name}.png`,
    fullPage: true,
  });
  expect(
    (await new AxeBuilder({ page }).include('.support-chat').analyze())
      .violations,
  ).toEqual([]);
  await page
    .getByRole('button', { name: 'Bot freigeben', exact: true })
    .click();
  await expect(page.locator('.chat-history')).toContainText(
    'an den digitalen Assistenten zurückgegeben',
  );
  await page.locator('#support-chat-input').fill('Danke, noch eine Frage.');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(page.locator('.chat-history')).toContainText(
    'Danke, noch eine Frage.',
  );
  await page
    .getByRole('button', { name: 'Lena übernimmt', exact: true })
    .click();
  await page.getByRole('button', { name: 'Abschließen', exact: true }).click();
  await expect(page.locator('#support-chat-input')).toBeDisabled();
  await page
    .getByRole('button', { name: 'Neuen Chat starten', exact: true })
    .click();
  await expect(page.locator('#support-chat-input')).toBeEnabled();
  await expect(page.locator('.chat-history')).toBeEmpty();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
test('visitor and support can mark a problem solved, preserving resolution after refresh', async ({
  page,
}, info) => {
  await page.goto(supportUrl);
  await expect(page.locator('#support-chat-input')).toBeVisible();
  const newChat = page.getByRole('button', {
    name: 'Neuen Chat starten',
    exact: true,
  });
  if (await newChat.isVisible()) await newChat.click();
  await page
    .locator('#support-chat-input')
    .fill('Mein Problem ist jetzt geklärt.');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Problem gelöst', exact: true }),
  ).toBeEnabled();
  await page
    .getByRole('button', { name: 'Problem gelöst', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Problem gelöst' }),
  ).toBeVisible();
  await expect(page.locator('#support-chat-input')).toBeDisabled();
  await page.reload();
  await expect(page.locator('.chat-history')).toContainText(
    'Der Besucher hat das Problem als gelöst markiert',
  );
  await expect(
    page.getByRole('button', { name: 'Problem gelöst', exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: `test-results/problem-resolved-${info.project.name}.png`,
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'Neuen Chat starten', exact: true })
    .click();
  await expect(page.locator('#support-chat-input')).toBeEnabled();
  await page
    .locator('#support-chat-input')
    .fill('Die Supportperson kann auch lösen.');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  const list = await (await page.request.get(conversationsUrl)).json();
  await page.request.post(`${conversationsUrl}/${list[0].id}/demo`, {
    data: { action: 'resolve' },
  });
  await expect(
    page.getByRole('status').filter({ hasText: 'Problem gelöst' }),
  ).toBeVisible();
  await expect(page.locator('.chat-history')).toContainText(
    'Lena Demo vom Support hat das Problem als gelöst markiert',
  );
});

test('requests personal support with an empty composer and waits for takeover', async ({
  page,
}) => {
  for (const conversation of await (
    await page.request.get(conversationsUrl)
  ).json())
    if (conversation.status !== 'closed')
      await page.request.post(
        `${conversationsUrl}/${conversation.id}/resolve`,
        {
          data: {},
        },
      );

  await page.goto(supportUrl);
  const panel = page.locator('.support-chat');
  const input = panel.getByRole('textbox');
  await expect(input).toBeVisible();
  const start = panel.getByRole('button', { name: 'Neuen Chat starten' });
  if (await start.isVisible()) await start.click();
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue('');
  await expect(panel.locator('.chat-notice')).toHaveText(
    'Synthetische Demo · keine Weiterleitung an den Support.',
  );

  const request = panel.getByRole('button', {
    name: 'Ich möchte mit einer echten Person sprechen',
    exact: true,
  });
  const result = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/request-support'),
  );
  await request.press('Enter');
  const response = await result;
  expect(response.ok()).toBe(true);
  const waiting = await response.json();
  expect(waiting.status).toBe('waiting');
  expect(
    waiting.messages.filter(
      (message: { kind: string }) => message.kind === 'user',
    ),
  ).toEqual([]);

  const status = panel.locator('.chat-heading').getByRole('status');
  await expect(status).toContainText(
    'KI pausiert. Das Team muss den Chat noch übernehmen.',
  );
  await expect(status).not.toContainText('Lena Demo · Support');
  await expect(panel.locator('.message.user')).toHaveCount(0);
  await expect(request).toHaveCount(0);
  await panel
    .getByRole('button', { name: 'Lena übernimmt', exact: true })
    .click();
  await expect(status).toHaveText('Lena Demo · Support');
  await panel.getByRole('button', { name: 'Abschließen', exact: true }).click();
  await expect(input).toBeDisabled();
});

for (const [notification, deliveryStatus] of [
  ['pending', 'Persönlicher Support angefragt'],
  ['sent', 'Support-Team informiert'],
  ['failed', 'Zustellung verzögert · erneuter Versuch läuft'],
]) {
  test(`waiting explains takeover when notification is ${notification}`, async ({
    page,
  }) => {
    await page.route('**/api/v1/conversations', (route) =>
      route.fulfill({
        json: [
          {
            id: 'waiting-test',
            status: 'waiting',
            supportRequest: { notification },
            messages: [],
            seq: 0,
          },
        ],
      }),
    );
    await page.route('**/conversations/waiting-test/events?*', (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: ': connected\n\n',
      }),
    );
    await page.goto(supportUrl);
    const status = page.locator('.chat-heading').getByRole('status');
    await expect(status).toHaveText(
      `${deliveryStatus} · KI pausiert. Das Team muss den Chat noch übernehmen.`,
    );
  });
}

for (const [mode, channel] of [
  ['slack', 'Slack'],
  ['telegram', 'Telegram'],
  ['teams', 'Microsoft Teams'],
]) {
  test(`keeps the ${channel} sharing notice before and after the first message`, async ({
    page,
  }) => {
    // Change only the compiled public config of the demo entry bundle.
    await page.route('**/assets/index-*.js', async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      const demoConfig = /chatSupport:\{mode:"demo"\}/;
      if (!demoConfig.test(source)) return route.fulfill({ response });
      await route.fulfill({
        response,
        body: source.replace(
          demoConfig,
          `chatSupport:{mode:"${mode}",auth:"anonymous"}`,
        ),
      });
    });
    await page.route('**/api/v1/conversations/session', (route) =>
      route.fulfill({
        json: {
          token: 'test-token',
          name: 'Testgast',
          expiresAt: Date.now() + 60_000,
        },
      }),
    );
    const conversation = {
      id: 'channel-test',
      status: 'bot',
      messages: [],
      seq: 0,
    };
    await page.route('**/api/v1/conversations', (route) =>
      route.fulfill({
        json: route.request().method() === 'GET' ? [] : conversation,
      }),
    );
    await page.route('**/conversations/channel-test/events?*', (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body: ': connected\n\n',
      }),
    );
    await page.route('**/conversations/channel-test/messages', (route) => {
      expect(route.request().postDataJSON().content).toBe('Testfrage');
      return route.fulfill({ status: 204 });
    });
    await page.route('**/conversations/channel-test', (route) =>
      route.fulfill({
        json: {
          ...conversation,
          seq: 1,
          messages: [
            { id: 'first', kind: 'user', content: 'Testfrage', complete: true },
          ],
        },
      }),
    );
    await page.goto(supportUrl);
    const panel = page.locator('.support-chat');
    const input = panel.getByRole('textbox');
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue('');
    const notice = panel.locator('.chat-notice');
    const sharing = `Nachrichten werden mit dem Support in ${channel} geteilt.`;
    await expect(notice).toHaveText(sharing);
    await input.fill('Testfrage');
    await panel.getByRole('button', { name: 'Senden', exact: true }).click();
    await expect(panel.locator('.message.user')).toContainText('Testfrage');
    await expect(notice).toHaveText(sharing);
  });
}
