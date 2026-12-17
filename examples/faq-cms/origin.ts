export function cmsOrigin() {
  const value = process.env.FAQ_CMS_ORIGIN;
  if (!value) throw new Error('FAQ_CMS_ORIGIN ist erforderlich.');
  const url = URL.parse(value);
  if (
    !url ||
    url.origin !== value ||
    !['http:', 'https:'].includes(url.protocol) ||
    !/^faq-[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?\.localhost$/.test(url.hostname)
  )
    throw new Error(
      'FAQ_CMS_ORIGIN benötigt eine exakte HTTP(S)-Origin mit eigenem Host faq-<portal>.localhost.',
    );
  return url.origin;
}

export function acceptsWriteOrigin(headers: Headers, expected: string) {
  const origin = headers.get('origin');
  if (origin !== null) return origin === expected;
  return !headers.has('cookie') && !headers.has('sec-fetch-site');
}
