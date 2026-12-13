import { describe, expect, it } from 'vitest';
import { auditIdsToDrop } from './engine';

const now = new Date('2026-06-15T00:00:00.000Z');
const day = 86_400_000;

function row(id: string, daysAgo: number) {
  return { id, createdAt: new Date(now.getTime() - daysAgo * day) };
}

describe('audit prune FR-ADM-003', () => {
  it('drops rows older than the age and then the oldest past the cap', () => {
    const rows = [row('old', 100), row('mid', 10), row('new', 1), row('newer', 0)];
    expect(auditIdsToDrop(rows, 90, 2, now).sort()).toEqual(['mid', 'old']);
  });

  it('does not delete fresh rows just to sit below the cap', () => {
    const rows = [row('a', 1), row('b', 2)];
    expect(auditIdsToDrop(rows, 90, 5, now)).toEqual([]);
  });

  it('uses the stricter rule when age already leaves fewer than the cap', () => {
    const rows = [row('old', 100), row('fresh', 1)];
    expect(auditIdsToDrop(rows, 90, 1, now)).toEqual(['old']);
  });
});
