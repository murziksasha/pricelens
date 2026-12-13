import { describe, expect, it } from 'vitest';
import {
  assertSafeBackupName,
  backupCreatedAt,
  backupFileName,
  backupsToDelete,
  isBackupPayload,
  parseBackupName,
  uploadedBackupName,
  type BackupFile,
  type BackupRetention,
} from './backup-files';

const DAY = 86_400_000;
const now = new Date('2026-06-15T00:00:00.000Z');
const policy: BackupRetention = { autoDays: 30, manualDays: 90, floor: 3, safetyKeep: 3 };

function stamped(daysAgo: number, kind: BackupFile['kind'], index = 0): BackupFile {
  const at = new Date(now.getTime() - daysAgo * DAY - index);
  return { name: backupFileName(kind, at), mtimeMs: at.getTime(), size: 10, kind };
}

describe('backup rotation FR-ADM-004', () => {
  it('keeps fresh files even when there are more than the floor', () => {
    const files = Array.from({ length: 12 }, (_, index) => stamped(1, 'auto', index));
    expect(backupsToDelete(files, policy, [], now)).toEqual([]);
  });

  it('deletes expired files oldest first down to the floor', () => {
    const files = Array.from({ length: 6 }, (_, index) => stamped(40, 'auto', index));
    const dropped = backupsToDelete(files, policy, [], now);
    const oldest = [...files].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 3).map((file) => file.name);
    expect(dropped).toEqual(oldest);
  });

  it('applies 90 days to manual and 30 days to auto', () => {
    const manual = stamped(40, 'manual');
    const autos = Array.from({ length: 4 }, (_, index) => stamped(40, 'auto', index + 1));
    const dropped = backupsToDelete([manual, ...autos], policy, [], now);
    expect(dropped).not.toContain(manual.name);
    expect(dropped).toHaveLength(2);
    expect(dropped.every((name) => name.endsWith('-auto.dump'))).toBe(true);
  });

  it('rotates the safety pool on its own', () => {
    const ordinary = Array.from({ length: 4 }, (_, index) => stamped(1, 'auto', index));
    const safeties = Array.from({ length: 5 }, (_, index) => stamped(200, 'safety', index));
    const dropped = backupsToDelete([...ordinary, ...safeties], policy, [], now);
    expect(dropped.every((name) => name.endsWith('-safety.dump'))).toBe(true);
    expect(dropped).toHaveLength(2);
  });

  it('does not delete a protected name in this pass', () => {
    const files = Array.from({ length: 6 }, (_, index) => stamped(40, 'auto', index));
    const oldest = [...files].sort((a, b) => backupCreatedAt(a.name)!.getTime() - backupCreatedAt(b.name)!.getTime())[0];
    const dropped = backupsToDelete(files, policy, [oldest.name], now);
    expect(dropped).not.toContain(oldest.name);
    expect(dropped).toHaveLength(3);
  });

  it('keeps a name with no parseable time', () => {
    const loose: BackupFile = { name: 'pricelens-n0-manual.dump', mtimeMs: 1, size: 10, kind: 'manual' };
    const expired = Array.from({ length: 4 }, (_, index) => stamped(100, 'manual', index));
    const dropped = backupsToDelete([loose, ...expired], policy, [], now);
    expect(dropped).not.toContain(loose.name);
    expect(dropped).toHaveLength(2);
  });

  it('starts a new manual clock when an upload is stored', () => {
    const uploaded = uploadedBackupName(now);
    expect(uploaded).toBe(backupFileName('manual', now));
    expect(backupCreatedAt(uploaded)?.toISOString()).toBe(now.toISOString());
    expect(uploaded).not.toBe('pricelens-2020-01-01T00-00-00-000Z-manual.dump');
  });

  it('accepts only pg_dump custom-format payloads', () => {
    expect(isBackupPayload(Buffer.from('PGDMP\u0001'))).toBe(true);
    expect(isBackupPayload(Buffer.from([0x1f, 0x8b, 0, 0, 0]))).toBe(false);
    expect(isBackupPayload(Buffer.from('-- PostgreSQL database dump'))).toBe(false);
    expect(isBackupPayload(Buffer.from('hello'))).toBe(false);
  });

  it('only .dump names are valid', () => {
    expect(parseBackupName('pricelens-x-manual.dump')).toBe('manual');
    expect(parseBackupName('pricelens-x-manual.sql')).toBeNull();
    expect(() => assertSafeBackupName('../pricelens-x-manual.dump')).toThrow();
  });
});
