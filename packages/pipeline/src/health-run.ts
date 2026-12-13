import type { PrismaClient } from '@pricelens/db';
import { checkSite, type LoadPage } from './engine';

type HealthChecker = (prisma: PrismaClient, siteId: string, load: LoadPage) => Promise<void>;

/**
 * Claim one queued health run and walk its site snapshot (FR-REL-006).
 * Cancel is checked before each remaining site: the current site still finishes,
 * then the run becomes `cancelled` and no further site starts.
 * A throw here marks the run `error`. Per-site failures stay inside `checkSite`.
 */
export async function drainHealthRun(
  prisma: PrismaClient,
  load: LoadPage,
  check: HealthChecker = checkSite,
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
    for (const siteId of queued.siteIds) {
      const fresh = await prisma.healthRun.findUnique({ where: { id: queued.id } });
      if (fresh?.status === 'canceling') {
        await finish('cancelled', null);
        return;
      }
      await prisma.healthRun.update({
        where: { id: queued.id },
        data: { currentSiteId: siteId, currentSiteStartedAt: new Date() },
      });
      await check(prisma, siteId, load);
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
}
