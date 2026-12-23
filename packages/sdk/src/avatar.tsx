import { useState } from 'react';
import type { PublicConfig } from './index.js';
export function avatarUrl(
  config: PublicConfig,
  id: string,
  name: string,
  provider?: string,
) {
  return (
    config.avatarOverrides[id] ??
    config.avatarNames?.[
      name.normalize('NFKC').trim().toLocaleLowerCase('de')
    ] ??
    (provider ? config.apiUrl + '/api/v1' + provider : undefined)
  );
}
/** Up to two initials; empty when the name has no letters or digits. */
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((s) => s[0] ?? '')
    .slice(0, 2)
    .join('');
}
export function Avatar({
  config,
  id,
  name,
  provider,
}: {
  config: PublicConfig;
  id: string;
  name: string;
  provider?: string;
}) {
  const src = avatarUrl(config, id, name, provider);
  const [failed, setFailed] = useState<string>();
  const letters = initials(name);
  return src && failed !== src ? (
    <img
      className="avatar w-[54px] h-[54px] rounded-full grid place-items-center bg-soft text-accent dark:text-ink text-[1.25rem] font-semibold object-cover"
      src={src}
      alt={'Profilbild ' + name}
      onError={() => setFailed(src)}
    />
  ) : (
    <span
      className="avatar w-[54px] h-[54px] rounded-full grid place-items-center bg-soft text-accent dark:text-ink text-[1.25rem] font-semibold object-cover"
      aria-hidden="true"
    >
      {letters || (
        <svg
          viewBox="0 0 24 24"
          className="w-[55%] h-[55%]"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z" />
        </svg>
      )}
    </span>
  );
}
