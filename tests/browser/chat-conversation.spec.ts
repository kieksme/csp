import { test, expect, type Page } from '@playwright/test';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function ask(page: Page, text: string, answers: number) {
  await page.locator('#chat-input').fill(text);
  await page.getByRole('button', { name: 'Frage senden' }).click();
  await expect(page.getByText('synthetische Demo-Antwort')).toHaveCount(
    answers,
  );
  await expect(
    page.getByRole('button', { name: 'Frage senden' }),
  ).toBeDisabled();
}
test('sends one conversationId per chat, in memory only, and a new one after "new chat"', async ({
  page,
}) => {
  const bodies: { messages: unknown[]; conversationId?: string }[] = [];
  await page.route('**/api/v1/chat', async (route) => {
    if (route.request().method() === 'POST')
      bodies.push(route.request().postDataJSON());
    await route.continue();
  });
  await page.goto('/');
  await ask(page, 'Erste Frage', 1);
  await ask(page, 'Zweite Frage', 2);
  expect(bodies).toHaveLength(2);
  expect(bodies[0].conversationId).toMatch(UUID);
  expect(bodies[1].conversationId).toBe(bodies[0].conversationId);
  await page.getByRole('button', { name: 'Problem gelöst' }).click();
  await page.getByRole('button', { name: 'Neuen Chat starten' }).click();
  await ask(page, 'Dritte Frage', 1);
  expect(bodies).toHaveLength(3);
  expect(bodies[2].conversationId).toMatch(UUID);
  expect(bodies[2].conversationId).not.toBe(bodies[0].conversationId);
  // The id lives in memory only.
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(stored).not.toContain(bodies[0].conversationId!);
  expect(stored).not.toContain(bodies[2].conversationId!);
});
