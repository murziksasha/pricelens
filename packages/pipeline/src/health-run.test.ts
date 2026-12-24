import type { PrismaClient } from '@pricelens/db';
import { describe, expect, it } from 'vitest';
import type { LoadPage } from './engine';
import { closeStalledHealthRuns, drainHealthRun, healthRunIsStale } from './health-run';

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

  it('records a site timeout and checks the next site', async () => {
    const run = {
      id: 'run-timeout',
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
    const health: Array<{ siteId: string; status: string; error: string; latencyMs: number }> = [];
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
      siteHealth: {
        create: async ({ data }: { data: { siteId: string; status: string; error: string; latencyMs: number } }) => {
          health.push(data);
          return data;
        },
      },
    };
    const load: LoadPage = async () => '';

    await drainHealthRun(
      db as unknown as PrismaClient,
      load,
      async (_prisma, siteId) => {
        calls.push(siteId);
        if (siteId === 'site-a') await new Promise<void>(() => undefined);
      },
      30,
    );

    expect(calls).toEqual(['site-a', 'site-b']);
    expect(health).toEqual([
      expect.objectContaining({ siteId: 'site-a', status: 'red', error: 'timeout' }),
    ]);
    expect(health[0].latencyMs).toBeGreaterThanOrEqual(30);
    expect(run.status).toBe('complete');
    expect(run.done).toBe(2);
    expect(run.currentSiteId).toBeNull();
    expect(run.currentSiteStartedAt).toBeNull();
    expect(run.error).toBeNull();
  });
});

describe('closeStalledHealthRuns FR-REL-006', () => {
  it('closes a running run that has not moved for 90s and keeps a live one', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const stalled = {
      id: 'stalled',
      status: 'running',
      startedAt: new Date(now.getTime() - 10 * 60_000),
      currentSiteId: 'site-olx' as string | null,
      currentSiteStartedAt: new Date(now.getTime() - 91_000) as Date | null,
      finishedAt: null as Date | null,
      error: null as string | null,
    };
    const live = {
      id: 'live',
      status: 'running',
      startedAt: new Date(now.getTime() - 10 * 60_000),
      currentSiteId: 'site-b' as string | null,
      currentSiteStartedAt: new Date(now.getTime() - 5_000) as Date | null,
      finishedAt: null as Date | null,
      error: null as string | null,
    };
    const rows = [stalled, live];
    const db = {
      healthRun: {
        findMany: async () => rows,
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; status: string };
          data: Record<string, unknown>;
        }) => {
          const row = rows.find((item) => item.id === where.id && item.status === where.status);
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      },
    };

    const closed = await closeStalledHealthRuns(db as unknown as PrismaClient, now);

    expect(closed).toBe(1);
    expect(stalled.status).toBe('error');
    expect(stalled.error).toBe('health_run_stalled');
    expect(stalled.finishedAt).toEqual(now);
    expect(stalled.currentSiteId).toBeNull();
    expect(stalled.currentSiteStartedAt).toBeNull();
    expect(live.status).toBe('running');
    expect(live.currentSiteId).toBe('site-b');
    expect(healthRunIsStale({ currentSiteStartedAt: null, startedAt: new Date(now.getTime() - 91_000) }, now.getTime())).toBe(
      true,
    );
    expect(healthRunIsStale({ currentSiteStartedAt: null, startedAt: null }, now.getTime())).toBe(false);
  });
});
