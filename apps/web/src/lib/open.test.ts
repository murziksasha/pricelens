import { describe, expect, it } from 'vitest';
import { isHttpUrl } from './open';

describe('openExternal URL guard FR-UI-008', () => {
  it('only opens http(s) listing URLs', () => {
    expect(isHttpUrl('https://www.olx.ua/d/obyavlenie/x.html')).toBe(true);
    expect(isHttpUrl('http://rozetka.com.ua/p1')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('file:///C:/Windows')).toBe(false);
    expect(isHttpUrl('not a url')).toBe(false);
  });
});
