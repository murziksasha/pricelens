import { describe, expect, it } from 'vitest';
import { siteHealthLabel } from './site-status';

describe('siteHealthLabel', () => {
  const now = new Date('2026-12-07T12:00:00Z');

  it('lets an active pause win over the last probe', () => {
    expect(siteHealthLabel(new Date('2026-12-07T12:15:00Z'), 'green', now)).toBe('paused');
  });

  it('returns the latest probe once the pause has expired', () => {
    expect(siteHealthLabel(new Date('2026-12-07T11:00:00Z'), 'red', now)).toBe('red');
    expect(siteHealthLabel(null, 'yellow', now)).toBe('yellow');
  });

  it('is unknown when the site has never been checked', () => {
    expect(siteHealthLabel(null, null, now)).toBe('unknown');
    expect(siteHealthLabel(null, 'other', now)).toBe('unknown');
  });
});
