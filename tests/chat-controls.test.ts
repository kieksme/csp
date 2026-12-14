import { expect, it, vi } from 'vitest';
import type { KeyboardEvent } from 'react';
import {
  distanceToEnd,
  scrollStep,
  sendShortcut,
} from '../packages/plugin-chat/src/chat-controls.js';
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
const metrics = (scrollTop: number) => ({
  scrollHeight: 1000,
  scrollTop,
  clientHeight: 300,
});
it('measures the distance to the end', () => {
  expect(distanceToEnd(metrics(700))).toBe(0);
  expect(distanceToEnd(metrics(100))).toBe(600);
});
it('keeps the reader pinned at intermediate positions of a running animation', () => {
  expect(scrollStep(true, 100, metrics(300))).toEqual({
    animating: true,
    pinned: true,
  });
});
it('ends the animation once the end is near', () => {
  expect(scrollStep(true, 300, metrics(650))).toEqual({
    animating: false,
    pinned: true,
  });
});
it('treats scrolling up during an animation as the reader taking over', () => {
  expect(scrollStep(true, 300, metrics(100))).toEqual({
    animating: false,
    pinned: false,
  });
});
it('uses the 80 px threshold without an animation', () => {
  expect(scrollStep(false, 0, metrics(621))).toEqual({
    animating: false,
    pinned: true,
  });
  expect(scrollStep(false, 0, metrics(620))).toEqual({
    animating: false,
    pinned: false,
  });
});
