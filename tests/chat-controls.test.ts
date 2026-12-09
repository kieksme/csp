import { expect, it, vi } from 'vitest';
import type { KeyboardEvent } from 'react';
import { sendShortcut } from '../packages/plugin-chat/src/chat-controls.js';
const fake = (init: Record<string, unknown>, disabled = false) => {
  const requestSubmit = vi.fn(),
    preventDefault = vi.fn();
  sendShortcut(
    {
      key: 'Enter',
      shiftKey: false,
      repeat: false,
      nativeEvent: { isComposing: false },
      currentTarget: { form: { requestSubmit } },
      preventDefault,
      ...init,
    } as unknown as KeyboardEvent<HTMLTextAreaElement>,
    disabled,
  );
  return { requestSubmit, preventDefault };
};
it('submits on Enter', () => {
  const { requestSubmit, preventDefault } = fake({});
  expect(requestSubmit).toHaveBeenCalledTimes(1);
  expect(preventDefault).toHaveBeenCalledTimes(1);
});
it('leaves Shift+Enter to the browser', () => {
  const { requestSubmit, preventDefault } = fake({ shiftKey: true });
  expect(requestSubmit).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});
it.each([
  ['composition', { nativeEvent: { isComposing: true } }],
  ['repeat', { repeat: true }],
  ['other keys', { key: 'a' }],
])('does nothing for %s', (_, init) => {
  const { requestSubmit, preventDefault } = fake(init);
  expect(requestSubmit).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});
it('swallows Enter without submitting when disabled', () => {
  const { requestSubmit, preventDefault } = fake({}, true);
  expect(requestSubmit).not.toHaveBeenCalled();
  expect(preventDefault).toHaveBeenCalledTimes(1);
});
