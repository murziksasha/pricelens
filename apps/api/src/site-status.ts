/** Latest probe shown next to a site checkbox (FR-SITE-005, FR-UI-003). A pause wins over the probe. */
export type SiteHealthLabel = 'paused' | 'green' | 'yellow' | 'red' | 'unknown';

export function siteHealthLabel(
  pausedUntil: Date | null,
  latest: string | null | undefined,
  now: Date,
): SiteHealthLabel {
  if (pausedUntil && pausedUntil.getTime() > now.getTime()) return 'paused';
  if (latest === 'green' || latest === 'yellow' || latest === 'red') return latest;
  return 'unknown';
}
