import { useEffect, useState } from 'react';
import { useLive, DataState } from './browser.js';
import {
  safeTimezone,
  type BrowserContext,
  type Schedule,
  type Person,
} from './index.js';
import { Avatar } from './avatar.js';
import { dutyState, nextShiftLabel } from './index.js';

export function DutyHero(
  ctx: BrowserContext & { schedulePath?: string; teamPath?: string },
) {
  const live = useLive<Schedule>(ctx, ctx.schedulePath ?? '/schedule');
  const team = useLive<Person[]>(ctx, ctx.teamPath ?? '/team');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { current, next } = dutyState(live.data?.shifts ?? [], now);
  const confirmed = !live.loading && !live.stale && !!live.data;
  const person = confirmed ? current[0] : undefined;
  const timezone = safeTimezone(live.data?.timezone ?? 'Europe/Berlin');
  const profile = team.data?.find((p) => p.id === person?.userId);
  return (
    <>
      <div className="hero-copy pt-7 pb-9 px-15 z-[1] wide:[animation:arrive_0.6s_ease_both] contained:p-11.25 compact:pt-5 compact:pb-9 compact:pl-7.5 compact:pr-7.5 narrow:pt-5 narrow:pb-7.5 narrow:pl-6.25 narrow:pr-6.25 duty-copy">
        <p className="eyebrow font-mono text-[0.6875rem] uppercase tracking-[2px] m-[0_0_calc(var(--spacing)_*_4.25)]">
          <span className="signal-mark w-[6px] h-[6px] bg-accent-secondary rounded-full" />{' '}
          {person
            ? ctx.t('sdk.duty.eyebrow.onDuty')
            : confirmed
              ? ctx.t('sdk.duty.eyebrow.offShift')
              : ctx.t('sdk.duty.eyebrow.team')}
        </p>
        <div aria-live="polite" aria-atomic="true">
          <h1 className="duty-greeting text-[clamp(32px,4vw,56px)] tracking-[-2px] leading-[1.08] max-w-[680px] font-semibold my-5.5">
            {person ? (
              <>
                {ctx.t('sdk.duty.greeting')}{' '}
                <span className="duty-name block">{person.name}.</span>
              </>
            ) : live.loading ? (
              ctx.t('sdk.duty.checking')
            ) : !confirmed ? (
              ctx.t('sdk.duty.unconfirmed')
            ) : (
              ctx.t('sdk.duty.nobody')
            )}
          </h1>
          {person ? (
            <>
              <p className="duty-question text-[clamp(22px,2.5vw,32px)] mt-6 mb-3 font-semibold">
                {ctx.t('sdk.duty.question')}
              </p>
              <p className="hero-description text-[1rem] leading-[1.8] [color:color-mix(in_srgb,_var(--hero-ink)_85%,_var(--hero))] max-w-[475px] narrow:text-[0.875rem]">
                {ctx.t('sdk.duty.onShiftNote')}
              </p>
              {current.length > 1 && (
                <p className="hero-description text-[1rem] leading-[1.8] [color:color-mix(in_srgb,_var(--hero-ink)_85%,_var(--hero))] max-w-[475px] narrow:text-[0.875rem]">
                  {ctx.t('sdk.duty.alsoOnDuty', {
                    names: current
                      .slice(1)
                      .map((s) => s.name)
                      .join(', '),
                  })}
                </p>
              )}
            </>
          ) : confirmed ? (
            <p className="hero-description text-[1rem] leading-[1.8] [color:color-mix(in_srgb,_var(--hero-ink)_85%,_var(--hero))] max-w-[475px] narrow:text-[0.875rem]">
              {next
                ? nextShiftLabel(next.start, now, timezone, ctx)
                : ctx.t('sdk.duty.nextUnknown')}
            </p>
          ) : (
            <p className="hero-description text-[1rem] leading-[1.8] [color:color-mix(in_srgb,_var(--hero-ink)_85%,_var(--hero))] max-w-[475px] narrow:text-[0.875rem]">
              {ctx.t('sdk.duty.unconfirmedHint')}
            </p>
          )}
        </div>
        <p className="duty-timezone text-[0.75rem] text-hero-ink opacity-[0.85]">
          {ctx.t('sdk.duty.timezone', { timezone })}
        </p>
        {(live.stale || live.loading) && <DataState ctx={ctx} {...live} />}
      </div>
      {person && (
        <div
          className="duty-portrait flex flex-col items-center justify-end pt-8 px-8 min-w-0 compact:pt-0"
          key={person.userId}
        >
          <div className="relative isolate aspect-[1/1.15] w-full max-w-[320px] compact:max-w-[240px]">
            <div
              aria-hidden="true"
              className="duty-frame absolute bottom-0 inset-x-0 aspect-square rounded-full border-solid border-[4px] [border-color:color-mix(in_srgb,_var(--hero-ink)_25%,_transparent)] [background:color-mix(in_srgb,_var(--accent)_18%,_var(--hero))]"
            />
            <div className="absolute top-0 bottom-[4px] left-[4px] right-[4px] overflow-hidden [border-radius:0_0_50%_50%/0_0_43.5%_43.5%] [&_.avatar]:w-full [&_.avatar]:h-full [&_.avatar]:max-w-none [&_.avatar]:object-cover [&_.avatar]:object-bottom [&_.avatar]:bg-transparent [&_.avatar]:rounded-none [&_.avatar]:text-[64px] [&_.avatar]:flex [&_.avatar]:items-center [&_.avatar]:justify-center [&_.avatar]:text-hero-ink">
              <Avatar
                config={ctx.config}
                id={person.userId}
                name={person.name}
                provider={profile?.avatar}
              />
            </div>
          </div>
          <p className="duty-badge text-[0.8125rem] py-3 m-0 text-center">
            <span className="dot up inline-block w-[6px] h-[6px] rounded-full bg-accent-secondary" />{' '}
            {ctx.t('sdk.duty.badge', { name: person.name })}
          </p>
        </div>
      )}
    </>
  );
}
