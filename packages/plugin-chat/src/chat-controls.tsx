import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Translate } from '@kieksme/csp-sdk';
export function sendShortcut(
  event: KeyboardEvent<HTMLTextAreaElement>,
  disabled: boolean,
) {
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.nativeEvent.isComposing ||
    event.repeat
  )
    return;
  event.preventDefault();
  if (!disabled) event.currentTarget.form?.requestSubmit();
}
export function Shortcut({ id, t }: { id: string; t: Translate }) {
  return (
    <span id={id} className="chat-shortcut">
      {t('chat.shortcut')}
    </span>
  );
}
export function SendIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}
function resizeInput(field: HTMLTextAreaElement | null) {
  if (!field) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
}
/**
 * Grows the textarea with its content; the CSS `max-height` caps it.
 * `rendered` is false while the textarea is not in the DOM yet.
 */
export function useAutoGrow<T extends HTMLTextAreaElement>(
  value: string,
  rendered = true,
) {
  const field = useRef<T>(null);
  useLayoutEffect(() => resizeInput(field.current), [value]);
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        resizeInput(element);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [rendered]);
  return field;
}
type ScrollMetrics = {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
};
const pinDistance = 80;
export function distanceToEnd(element: ScrollMetrics) {
  return element.scrollHeight - element.scrollTop - element.clientHeight;
}
/**
 * Evaluates a scroll event. While a smooth scroll to the end runs it only moves
 * down, so intermediate positions keep the reader pinned; moving up means the
 * reader took over. The animation counts as done once the end is near.
 */
export function scrollStep(
  animating: boolean,
  previousTop: number,
  element: ScrollMetrics,
) {
  const near = distanceToEnd(element) < pinDistance;
  if (animating && element.scrollTop >= previousTop)
    return { animating: !near, pinned: true };
  return { animating: false, pinned: near };
}
const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export function useChatScroll(content: unknown, conversation?: string) {
  const history = useRef<HTMLDivElement>(null),
    pinned = useRef(true),
    animating = useRef(false),
    previousTop = useRef(0),
    positioned = useRef<unknown>(undefined);
  const [unread, setUnread] = useState(false);
  // Smooth scrolling only for followed content; resets and resizes jump.
  const scrollToEnd = (smooth: boolean) => {
    pinned.current = true;
    setUnread(false);
    const element = history.current;
    if (!element) return;
    if (smooth && !reducedMotion()) {
      animating.current = true;
      previousTop.current = element.scrollTop;
      element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
    } else {
      animating.current = false;
      element.scrollTop = element.scrollHeight;
    }
  };
  const follow = () => scrollToEnd(true);
  useLayoutEffect(() => {
    positioned.current = content;
    scrollToEnd(false);
  }, [conversation]);
  useLayoutEffect(() => {
    if (positioned.current === content) return;
    if (pinned.current) follow();
    else setUnread(true);
  }, [content]);
  useEffect(() => {
    const element = history.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) scrollToEnd(false);
    });
    observer.observe(element);
    // Reading takes over: stop the animation where it is and re-evaluate.
    const stop = () => {
      if (!animating.current) return;
      animating.current = false;
      element.scrollTo({ top: element.scrollTop, behavior: 'auto' });
      pinned.current = distanceToEnd(element) < pinDistance;
    };
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    for (const event of events)
      element.addEventListener(event, stop, { passive: true });
    return () => {
      observer.disconnect();
      for (const event of events) element.removeEventListener(event, stop);
    };
  }, []);
  return {
    history,
    follow,
    unread,
    onScroll: () => {
      const element = history.current;
      if (!element) return;
      const step = scrollStep(animating.current, previousTop.current, element);
      previousTop.current = element.scrollTop;
      animating.current = step.animating;
      pinned.current = step.pinned;
      if (pinned.current) setUnread(false);
    },
  };
}
export function NewMessages({
  visible,
  follow,
  t,
}: {
  visible: boolean;
  follow: () => void;
  t: Translate;
}) {
  return visible ? (
    <button type="button" className="chat-new-messages" onClick={follow}>
      {t('chat.newMessages')}
    </button>
  ) : null;
}

export function ChatHeading({
  status,
  state = 'bot',
  notice,
  headingLevel = 2,
  t,
}: {
  t: Translate;
  status: ReactNode;
  state?: string;
  notice?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <header className="chat-heading" data-state={state}>
      <span className="chat-emblem" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M5 10a7 7 0 0 1 14 0v6a3 3 0 0 1-3 3h-4" />
          <rect x="3" y="10" width="4" height="7" rx="2" />
          <rect x="17" y="10" width="4" height="7" rx="2" />
          <path d="M10 19h3" />
        </svg>
      </span>
      <div className="chat-heading-copy">
        <Heading>{t('chat.heading')}</Heading>
        <p className="chat-status" role="status">
          <span className="chat-status-dot" aria-hidden="true" />
          {status}
        </p>
        {notice && <p className="chat-notice">{notice}</p>}
      </div>
    </header>
  );
}
export function ChatWelcome({ t }: { t: Translate }) {
  return (
    <div className="chat-welcome">
      <p className="chat-welcome-title">{t('chat.welcome.title')}</p>
      <p>{t('chat.welcome.text')}</p>
    </div>
  );
}
