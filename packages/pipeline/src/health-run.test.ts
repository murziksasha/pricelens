import type { PrismaClient } from '@pricelens/db';
import { describe, expect, it } from 'vitest';
import type { LoadPage } from './engine';
import { drainHealthRun } from './health-run';

describe('drainHealthRun FR-REL-006', () => {
  it('finishes the current site and does not start the next one after cancel', async () => {
    const run = {
      id: 'run-1',
      status: 'queued',
      siteIds: ['site-a', 'site-b'],
      done: 0,
      total: 2,
      startedAt: null as Date | null,
      finishedAt: null as Date | null,
      createdAt: new Date('2026-12-11T12:00:00Z'),
      currentSiteId: null as string | null,
      currentSiteStartedAt: null as Date | null,
      error: null as string | null,
    };
    const calls: string[] = [];
    const db = {
      healthRun: {
        findFirst: async () => (run.status === 'queued' ? run : null),
        updateMany: async ({ where, data }: { where: { id: string; status: string }; data: Record<string, unknown> }) => {
          if (run.id !== where.id || run.status !== where.status) return { count: 0 };
          Object.assign(run, data);
          return { count: 1 };
        },
        findUnique: async () => run,
        update: async ({ data }: { data: { done?: { increment: number } } & Record<string, unknown> }) => {
          if (data.done && typeof data.done === 'object' && 'increment' in data.done) {
            run.done += data.done.increment;
            const rest = { ...data };
            delete rest.done;
            Object.assign(run, rest);
          } else {
            Object.assign(run, data);
          }
          return run;
        },
      },
    };
    const load: LoadPage = async () => '';

    await drainHealthRun(db as unknown as PrismaClient, load, async (_prisma, siteId) => {
      calls.push(siteId);
      expect(run.currentSiteId).toBe(siteId);
      if (siteId === 'site-a') run.status = 'canceling';
    });

    expect(calls).toEqual(['site-a']);
    expect(run.status).toBe('cancelled');
    expect(run.done).toBe(1);
    expect(run.currentSiteId).toBeNull();
    expect(run.currentSiteStartedAt).toBeNull();
    expect(run.finishedAt).toBeInstanceOf(Date);
    expect(run.error).toBeNull();
  });
});
