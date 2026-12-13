export interface BackupFile {
  name: string;
  mtimeMs: number;
  size: number;
  kind: 'auto' | 'manual' | 'safety';
}

/** FR-ADM-004 age plus floor. Safety is a separate count pool. */
export interface BackupRetention {
  autoDays: number;
  manualDays: number;
  floor: number;
  safetyKeep: number;
}

/** Only pg_dump custom-format files (-Fc) are created and restorable (pg_restore). */
const NAME = /^pricelens-[\w.-]+-(auto|manual|safety)\.dump$/;
const STAMP = /^pricelens-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-(auto|manual|safety)\.dump$/;
const DAY_MS = 86_400_000;

export function backupFileName(kind: 'auto' | 'manual' | 'safety', now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return `pricelens-${stamp}-${kind}.dump`;
}

/** Uploads always start a new manual clock. The original snapshot date is not kept. */
export function uploadedBackupName(now = new Date()): string {
  return backupFileName('manual', now);
}

export function parseBackupName(name: string): BackupFile['kind'] | null {
  const match = name.match(NAME);
  return (match?.[1] as BackupFile['kind']) ?? null;
}

/** Timestamp embedded in `pricelens-<stamp>-<kind>.dump`. Unparseable names return null. */
export function backupCreatedAt(name: string): Date | null {
  const match = name.match(STAMP);
  if (!match) return null;
  const iso = match[1].replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/, 'T$1:$2:$3.$4Z');
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function newestStamp(file: BackupFile): number {
  return backupCreatedAt(file.name)?.getTime() ?? file.mtimeMs;
}

/**
 * FR-ADM-004 delete expired ordinary files oldest first, stopping at `floor`.
 * Files inside their age, unparseable names, and `protect` stay.
 * Safety files beyond `safetyKeep` (newest by stamp) are deleted and do not count toward the floor.
 */
export function backupsToDelete(
  files: BackupFile[],
  policy: BackupRetention,
  protect: string[] = [],
  now = new Date(),
): string[] {
  const guarded = new Set(protect);
  const ordinary = files.filter((file) => file.kind !== 'safety');
  const expired = ordinary
    .filter((file) => !guarded.has(file.name))
    .map((file) => ({ file, at: backupCreatedAt(file.name) }))
    .filter((row): row is { file: BackupFile; at: Date } => row.at !== null)
    .filter((row) => {
      const days = row.file.kind === 'auto' ? policy.autoDays : policy.manualDays;
      return now.getTime() - row.at.getTime() > days * DAY_MS;
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const dropped: string[] = [];
  let remaining = ordinary.length;
  for (const row of expired) {
    if (remaining - 1 < policy.floor) break;
    dropped.push(row.file.name);
    remaining -= 1;
  }

  const safeties = files
    .filter((file) => file.kind === 'safety' && !guarded.has(file.name))
    .sort((a, b) => newestStamp(b) - newestStamp(a));
  dropped.push(...safeties.slice(Math.max(0, policy.safetyKeep)).map((file) => file.name));
  return dropped;
}

export function assertSafeBackupName(name: string): void {
  if (!NAME.test(name) || name.includes('..') || name.includes('/') || name.includes('\\')) {
    throw Object.assign(new Error('invalid_backup'), { code: 'invalid_backup' });
  }
}

/** Accepts pg_dump custom format only ("PGDMP" magic). Plain SQL / gzip cannot be restored with pg_restore. */
export function isBackupPayload(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('utf8') === 'PGDMP';
}
