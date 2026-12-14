import type { PrismaClient } from '@pricelens/db';
import { checkSite, type LoadPage } from './engine';

type HealthChecker = (prisma: PrismaClient, siteId: string, load: LoadPage) => Promise<void>;

/** Wall clock for one site, longer than the browser (35s) and HTTP (20s) budgets. FR-REL-006. */
export const HEALTH_SITE_LIMIT_MS = 90_000;

/** Runs this process is walking. A dead process leaves the set empty, so the stall closer can fire. */
const drainingRunIds = new Set<string>();

type RunClock = { currentSiteStartedAt: Date | null; startedAt: Date | null };

/**
 * Progress clock for a health run (FR-REL-006). The current site wins over the run start,
 * so a long run that is still moving is not stale. A queued run has neither clock.
 */
export function healthRunActivityAt(run: RunClock): Date | null {
  return run.currentSiteStartedAt ?? run.startedAt;
}

/** True when a claimed run has not moved for longer than the site limit. */
export function healthRunIsStale(run: RunClock, now = Date.now(), limitMs = HEALTH_SITE_LIMIT_MS): boolean {
  const activity = healthRunActivityAt(run);
  if (!activity) return false;
  return now - activity.getTime() > limitMs;
}

/**
 * Close `running` / `canceling` runs that nobody is still walking (FR-REL-006).
 * Covers a dead worker: the in-process site timer is gone, so the row would stay forever.
 * Does not write `site_health`.
 */
export async function closeStalledHealthRuns(prisma: PrismaClient, now = new Date()): Promise<number> {
  const runs = await prisma.healthRun.findMany({
    where: { status: { in: ['running', 'canceling'] } },
  });
  let closed = 0;
  for (const run of runs) {
    if (drainingRunIds.has(run.id)) continue;
    if (!healthRunIsStale(run, now.getTime())) continue;
    const updated = await prisma.healthRun.updateMany({
      where: { id: run.id, status: run.status },
      data: {
        status: 'error',
        error: 'health_run_stalled',
        finishedAt: now,
        currentSiteId: null,
        currentSiteStartedAt: null,
      },
    });
    closed += updated.count;
  }
  return closed;
}

/**
 * Claim one queued health run and walk its site snapshot (FR-REL-006).
 * Each site has a 90s wall limit. On expiry the site is stored red/timeout,
 * `done` advances, and the walk continues without waiting for the hung check.
 * Cancel is checked before each remaining site: the current site still finishes,
 * then the run becomes `cancelled` and no further site starts.
 * A throw here marks the run `error`. Per-site failures stay inside `checkSite`.
 */
export async function drainHealthRun(
  prisma: PrismaClient,
  load: LoadPage,
  check: HealthChecker = checkSite,
  siteLimitMs: number = HEALTH_SITE_LIMIT_MS,
): Promise<void> {
  const queued = await prisma.healthRun.findFirst({
    where: { status: 'queued' },
    orderBy: { createdAt: 'asc' },
  });
  if (!queued) return;
  const claim = await prisma.healthRun.updateMany({
    where: { id: queued.id, status: 'queued' },
    data: { status: 'running', startedAt: new Date() },
  });
  if (claim.count !== 1) return;

  drainingRunIds.add(queued.id);
  const finish = async (status: 'complete' | 'cancelled' | 'error', error: string | null) => {
    await prisma.healthRun.update({
      where: { id: queued.id },
      data: {
        status,
        error,
        finishedAt: new Date(),
        currentSiteId: null,
        currentSiteStartedAt: null,
      },
    });
  };

  try {
    try {
      for (const siteId of queued.siteIds) {
        const fresh = await prisma.healthRun.findUnique({ where: { id: queued.id } });
        if (fresh?.status === 'canceling') {
          await finish('cancelled', null);
          return;
        }
        const markedAt = new Date();
        await prisma.healthRun.update({
          where: { id: queued.id },
          data: { currentSiteId: siteId, currentSiteStartedAt: markedAt },
        });
        const pending = check(prisma, siteId, load).then(
          () => ({ kind: 'done' as const }),
          (error: unknown) => ({ kind: 'error' as const, error }),
        );
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timed = new Promise<{ kind: 'timeout' }>((resolve) => {
          timer = setTimeout(() => resolve({ kind: 'timeout' }), siteLimitMs);
        });
        const outcome = await Promise.race([pending, timed]);
        if (timer) clearTimeout(timer);
        if (outcome.kind === 'error') throw outcome.error;
        if (outcome.kind === 'timeout') {
          // The hung check is left running; a later write can only add history.
          await prisma.siteHealth.create({
            data: {
              siteId,
              status: 'red',
              error: 'timeout',
              latencyMs: Date.now() - markedAt.getTime(),
            },
          });
        }
        await prisma.healthRun.update({
          where: { id: queued.id },
          data: { currentSiteId: null, currentSiteStartedAt: null, done: { increment: 1 } },
        });
      }
      const after = await prisma.healthRun.findUnique({ where: { id: queued.id } });
      await finish(after?.status === 'canceling' ? 'cancelled' : 'complete', null);
    } catch (error) {
      console.error('health_run_error', error);
      await finish('error', error instanceof Error ? error.message : 'health_run_failed');
    }
  } finally {
    drainingRunIds.delete(queued.id);
  }
}
