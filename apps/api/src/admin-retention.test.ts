import { HttpException } from '@nestjs/common';
import { retentionSettingsInvalid } from '@pricelens/shared';
import { describe, expect, it } from 'vitest';
import { requireConfirm } from './confirm';

describe('admin retention FR-ADM-003 FR-ADM-004', () => {
  it('rejects out-of-range settings before a save', () => {
    expect(retentionSettingsInvalid({ audit_keep_days: 0 })).toBe(true);
    expect(retentionSettingsInvalid({ audit_keep_count: 5001 })).toBe(true);
    expect(retentionSettingsInvalid({ backup_auto_days: '' })).toBe(true);
    expect(retentionSettingsInvalid({ backup_floor: 3.5 })).toBe(true);
    expect(
      retentionSettingsInvalid({
        audit_keep_days: 90,
        audit_keep_count: 500,
        backup_auto_days: 30,
        backup_manual_days: 90,
        backup_floor: 3,
        backup_safety_keep: 3,
      }),
    ).toBe(false);
  });

  it('clear without confirm is confirmation_required', () => {
    try {
      requireConfirm(undefined);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getResponse()).toEqual({ error: 'confirmation_required' });
    }
  });

  it('delete-all without confirm is confirmation_required', () => {
    try {
      requireConfirm(false);
      expect.unreachable();
    } catch (error) {
      expect((error as HttpException).getStatus()).toBe(400);
      expect((error as HttpException).getResponse()).toEqual({ error: 'confirmation_required' });
    }
    expect(() => requireConfirm(true)).not.toThrow();
  });
});
