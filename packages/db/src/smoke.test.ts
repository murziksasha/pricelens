import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@pricelens/shared';

describe('db package smoke', () => {
  it('sees default settings from shared', () => {
    expect(DEFAULT_SETTINGS.backup_auto_days).toBe(30);
    expect(DEFAULT_SETTINGS.backup_manual_days).toBe(90);
    expect(DEFAULT_SETTINGS.backup_floor).toBe(3);
    expect(DEFAULT_SETTINGS.backup_safety_keep).toBe(3);
    expect(DEFAULT_SETTINGS.audit_keep_days).toBe(90);
    expect(DEFAULT_SETTINGS.audit_keep_count).toBe(500);
  });
});
