import { test, expect, type Locator, type Page } from '@playwright/test';

const supportUrl =
  process.env.CSP_BROWSER_SUPPORT_URL ?? 'http://127.0.0.1:4176';
const conversationsUrl =
  (process.env.CSP_BROWSER_SUPPORT_API ?? 'http://127.0.0.1:3017') +
  '/api/v1/conversations';

for (const support of [false, true]) {
  test(`chat keeps its composer usable and speakers distinct (${support ? 'support' : 'assistant'})`, async ({
    page,
  }, info) => {
    let existing: { id: string; status: string }[] = [];
    if (support) {
      existing = await (await page.request.get(conversationsUrl)).json();
      for (const c of existing)
        if (c.status !== 'closed')
          await page.request.post(`${conversationsUrl}/${c.id}/resolve`, {
            data: {},
          });
    }
    await page.goto(support ? supportUrl : '/');
    const panel = page.locator('.chat-panel');
    await expect(
      panel.getByRole('heading', { name: 'Service-Chat' }),
    ).toBeVisible();
    if (support && existing.length)
      await panel
        .getByRole('button', { name: 'Neuen Chat starten', exact: true })
        .click();
    const input = panel.getByRole('textbox');
    await expect(input).toBeEnabled();
    await input.fill('Meine E-Mail funktioniert nicht. Was kann ich prüfen?');
    const send = panel.getByRole('button', {
      name: support ? 'Senden' : 'Frage senden',
      exact: true,
    });
    await send.click();
    const user = panel.locator('.message.user').last();
    await expect(user.locator('.chat-author')).toHaveText('Sie');
    await expect(panel.locator('.message.assistant').last()).toBeVisible();
    if (!support)
      await expect(panel.locator('.chat-notice')).toHaveText(
        'Schreiben Sie dem digitalen Assistenten für automatische Antworten. Für persönlichen Kontakt rufen Sie direkt die Hotline an.',
      );
    const log = panel.getByRole('log', { name: 'Gesprächsverlauf' });
    await log.focus();
    await expect(log).toBeFocused();
    const history = await log.boundingBox();
    const bubble = await user.boundingBox();
    const button = await send.boundingBox();
    expect(button!.height).toBeGreaterThanOrEqual(44);
    expect(bubble!.x).toBeGreaterThan(history!.x);
    expect(button!.x + button!.width).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    );
    await input.fill('Dieser Entwurf bleibt bearbeitbar.');
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath('chat-light.png'),
    });
    await page
      .getByRole('button', { name: 'Dunkles Design aktivieren' })
      .click();
    await panel.evaluate(async (element) => {
      await Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished),
      );
    });
    await expect(input).toHaveValue('Dieser Entwurf bleibt bearbeitbar.');
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath('chat-dark.png'),
    });
  });
}

// Measures all elements in one page.evaluate, so every rect comes from the
// same layout state instead of from separate boundingBox() round trips.
async function measure(page: Page, ...locators: Locator[]) {
  const handles = await Promise.all(
    locators.map((locator) => locator.elementHandle()),
  );
  return page.evaluate(
    (elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element!.getBoundingClientRect();
        return { x, y, width, height };
      }),
    handles,
  );
}

async function openChat(page: Page, support: boolean) {
  await page.route('**/api/v1/chat/capabilities', (route) =>
    route.fulfill({ json: { transcription: true } }),
  );
  if (support) {
    for (const c of await (await page.request.get(conversationsUrl)).json())
      if (c.status !== 'closed')
        await page.request.post(`${conversationsUrl}/${c.id}/resolve`, {
          data: {},
        });
  }
  await page.goto(support ? supportUrl : '/');
  const panel = page.locator('.chat-panel');
  const start = panel.getByRole('button', {
    name: 'Neuen Chat starten',
    exact: true,
  });
  const input = panel.getByRole('textbox');
  // A closed conversation shows the start button a moment after the field.
  await expect(async () => {
    if (support && (await start.isVisible())) await start.click();
    await expect(input).toBeEnabled({ timeout: 1000 });
  }).toPass();
  // Timing guard: measure only once the composer box is unchanged between two
  // polls. The cause of the CI-only geometry flakes is not confirmed.
  const composerBox = panel.locator('.chat-composer');
  let last = '';
  await expect
    .poll(async () => {
      const current = JSON.stringify(await composerBox.boundingBox());
      const settled = current === last;
      last = current;
      return settled;
    })
    .toBe(true);
  return {
    panel,
    input,
    send: panel.getByRole('button', {
      name: support ? 'Senden' : 'Frage senden',
      exact: true,
    }),
    shortcut: page.locator(
      support ? '#support-chat-shortcut' : '#chat-shortcut',
    ),
  };
}

for (const support of [false, true]) {
  const mode = support ? 'support' : 'assistant';
  for (const width of [375, 1440]) {
    test(`empty ${mode} entry fits at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 800 });
      const { panel, input } = await openChat(page, support);
      const heading = panel.getByRole('heading', {
        name: 'Service-Chat',
        level: 2,
      });
      const status = panel.getByRole('status').filter({
        hasText: 'Digitaler Assistent',
      });
      const notice = panel.locator('.chat-notice');
      const composer = panel.locator('.chat-composer');
      const request = panel.getByRole('button', {
        name: 'Ich möchte mit einer echten Person sprechen',
        exact: true,
      });
      await expect(panel.getByRole('heading')).toHaveCount(1);
      await expect(panel.getByText('Was können wir für Sie tun?')).toHaveCount(
        0,
      );
      await expect(input).toHaveValue('');
      await expect(notice).toHaveText(
        support
          ? 'Synthetische Demo · keine Weiterleitung an den Support.'
          : 'Schreiben Sie dem digitalen Assistenten für automatische Antworten. Für persönlichen Kontakt rufen Sie direkt die Hotline an.',
      );
      const hints = [notice];
      if (support) {
        const entry = panel.getByText(
          'Schreiben Sie dem digitalen Assistenten oder fragen Sie persönlichen Support an.',
        );
        await expect(entry).toBeVisible();
        hints.push(entry);
        await expect(request).toBeEnabled();
      } else {
        await expect(request).toHaveCount(0);
      }
      const controls = [
        heading,
        status,
        ...hints,
        input,
        ...(support ? [request] : []),
      ];
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await panel.evaluate((element) =>
        element.scrollIntoView({ block: 'start', behavior: 'instant' }),
      );
      const [panelBox, composerBox, ...controlBoxes] = await measure(
        page,
        panel,
        composer,
        ...controls,
      );
      for (const box of controlBoxes) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(800);
      }
      for (const control of [
        heading,
        status,
        ...hints,
        ...(support ? [request] : []),
      ]) {
        expect(
          await control.evaluate(
            (element) =>
              element.scrollWidth <= element.clientWidth &&
              element.scrollHeight <= element.clientHeight,
          ),
        ).toBe(true);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await info.attach('panel-to-composer', {
        body: String(composerBox.y - panelBox.y),
        contentType: 'text/plain',
      });
    });
  }

  test(`composer is one rounded container with a borderless field (${mode})`, async ({
    page,
  }) => {
    const { panel, input, send, shortcut } = await openChat(page, support);
    const composer = panel.locator('.chat-composer');
    const box = await composer.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        border: style.borderTopWidth,
        radius: parseFloat(style.borderTopLeftRadius),
        background: style.backgroundColor,
      };
    });
    expect(box.border).toBe('1px');
    expect(box.radius).toBeGreaterThanOrEqual(16);
    const field = await input.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        border: style.borderTopWidth,
        background: style.backgroundColor,
        resize: style.resize,
      };
    });
    expect(field.border).toBe('0px');
    expect(field.background).toBe('rgba(0, 0, 0, 0)');
    expect(field.resize).toBe('none');
    // Nothing between the container and the field draws a surface or border.
    const between = await input.evaluate((element) => {
      const found: string[] = [];
      for (
        let node = element.parentElement;
        node && !node.classList.contains('chat-composer');
        node = node.parentElement
      ) {
        const style = getComputedStyle(node);
        if (
          style.borderTopWidth !== '0px' ||
          style.backgroundColor !== 'rgba(0, 0, 0, 0)'
        )
          found.push(node.className);
      }
      return found;
    });
    expect(between).toEqual([]);

    // The container shows the focus, not the field. The assistant focuses its
    // field on open (autoFocus), so blur it first to read the unfocused style.
    const containerStyle = () =>
      composer.evaluate((element) => {
        const style = getComputedStyle(element);
        return `${style.borderTopColor}|${style.boxShadow}`;
      });
    await input.blur();
    await expect(input).not.toBeFocused();
    // Wait until the focus transition has settled on the unfocused style.
    let before = await containerStyle();
    await expect
      .poll(async () => {
        const current = await containerStyle();
        const settled = current === before;
        before = current;
        return settled;
      })
      .toBe(true);
    await input.focus();
    await expect.poll(containerStyle).not.toBe(before);
    expect(
      await input.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.outlineStyle === 'none' || style.outlineWidth === '0px';
      }),
    ).toBe(true);

    // The send button is a round icon button with a name and no visible text.
    expect(((await send.textContent()) ?? '').trim()).toBe('');
    await expect(send.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await expect(send).toHaveAttribute('type', 'submit');
    await expect(send).toBeDisabled();
    const sendBox = await send.boundingBox();
    expect(sendBox!.width).toBe(44);
    expect(sendBox!.height).toBe(44);
    expect(
      await send.evaluate((element) =>
        parseFloat(getComputedStyle(element).borderTopLeftRadius),
      ),
    ).toBeGreaterThanOrEqual(22);
    await input.fill('Text');
    await expect(send).toBeEnabled();

    // The hint stays connected to the field but is visually hidden.
    await expect(shortcut).toHaveText(
      'Enter zum Senden, Shift+Enter für neue Zeile',
    );
    await expect(input).toHaveAttribute(
      'aria-describedby',
      support ? 'support-chat-shortcut' : 'chat-shortcut',
    );
    const hintBox = await shortcut.boundingBox();
    expect(hintBox!.width).toBeLessThanOrEqual(1);
    expect(hintBox!.height).toBeLessThanOrEqual(1);
  });

  test(`empty composer is one compact row (${mode})`, async ({ page }) => {
    const { panel, input, send } = await openChat(page, support);
    const composer = panel.locator('.chat-composer');
    const form = composer.locator('form.chat-form');
    const [formBox, inputBox, sendBox] = await measure(page, form, input, send);
    expect(formBox!.height).toBeLessThanOrEqual(48);
    expect(
      Math.abs(
        inputBox!.y + inputBox!.height / 2 - sendBox!.y - sendBox!.height / 2,
      ),
    ).toBeLessThanOrEqual(4);
    expect(sendBox!.x).toBeGreaterThanOrEqual(inputBox!.x + inputBox!.width);
    // Without the voice notice the container is one row plus padding and border.
    const composerBox = await composer.boundingBox();
    const voice = composer.locator('.chat-voice');
    const voiceSpace = (await voice.count())
      ? await voice.evaluate(
          (element) =>
            element.getBoundingClientRect().height +
            parseFloat(getComputedStyle(element).marginTop),
        )
      : 0;
    expect(composerBox!.height - voiceSpace).toBeLessThanOrEqual(64);
    // Focusing the field moves nothing.
    await input.focus();
    expect((await composer.boundingBox())!.height).toBe(composerBox!.height);
  });

  test(`composer field grows with its content up to 180px (${mode})`, async ({
    page,
  }) => {
    const { input, send } = await openChat(page, support);
    const height = async () => (await input.boundingBox())!.height;
    const single = await height();
    await input.fill('a\nb\nc\nd');
    await expect.poll(height).toBeGreaterThan(single);
    // The buttons stay at the bottom of the growing row.
    const [grown, sendBox] = await measure(page, input, send);
    expect(
      grown!.y + grown!.height - (sendBox!.y + sendBox!.height),
    ).toBeLessThanOrEqual(12);
    await input.fill('Zeile\n'.repeat(60));
    await expect.poll(height).toBeGreaterThan(150);
    expect(await height()).toBeLessThanOrEqual(180);
  });

  for (const width of [450, 375]) {
    test(`composer fits ${width}px without overflow and keeps its actions in one row (${mode})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const { panel, input, send } = await openChat(page, support);
      await input.fill('Text');
      const microphone = panel.getByRole('button', {
        name: 'Nachricht diktieren',
        exact: true,
      });
      await expect(microphone).toBeVisible();
      let [micBox, sendBox] = await measure(page, microphone, send);
      const centreOffset = async () => {
        [micBox, sendBox] = await measure(page, microphone, send);
        return Math.abs(
          micBox.y + micBox.height / 2 - sendBox.y - sendBox.height / 2,
        );
      };
      // Timing guard: poll until the centres align (1px tolerance); the exact
      // cause of the first-run 10px offset seen in CI is not confirmed.
      // micBox/sendBox hold the rects of the last poll, asserted below.
      await expect.poll(centreOffset).toBeLessThanOrEqual(1);
      for (const button of [micBox, sendBox]) {
        expect(button!.width).toBe(44);
        expect(button!.height).toBe(44);
      }
      expect(sendBox!.x + sendBox!.width).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  }
}
