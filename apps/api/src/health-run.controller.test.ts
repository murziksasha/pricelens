import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./queue', () => ({
  publishHealth: vi.fn(async () => undefined),
}));

import { AdminController } from './controllers/admin.controller';
import { publishHealth } from './queue';

const siteId = '11111111-1111-1111-1111-111111111111';

function runRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'run-live',
    status: 'running',
    total: 2,
    done: 1,
    startedAt: new Date(Date.now() - 10 * 60_000),
    finishedAt: null,
    createdAt: new Date(),
    siteIds: [siteId, '22222222-2222-2222-2222-222222222222'],
    currentSiteId: siteId,
    currentSiteStartedAt: new Date(),
    error: null,
    ...overrides,
  };
}

function controllerFor(inProgress: ReturnType<typeof runRow> | null) {
  const created = runRow({
    id: 'run-new',
    status: 'queued',
    done: 0,
    startedAt: null,
    currentSiteId: null,
    currentSiteStartedAt: null,
    siteIds: [siteId],
    total: 1,
  });
  const prisma = {
    healthRun: {
      findFirst: async () => inProgress,
      create: async () => created,
    },
    site: {
      findMany: async () => [{ id: siteId }],
    },
  };
  return { controller: new AdminController(prisma as never), created };
}

describe('runHealth FR-REL-006', () => {
  beforeEach(() => {
    vi.mocked(publishHealth).mockClear();
  });

  it('reuses a running run whose current site started within 90s', async () => {
    const live = runRow();
    const { controller } = controllerFor(live);
    const body = await controller.runHealth();
    expect(body.id).toBe('run-live');
    expect(publishHealth).not.toHaveBeenCalled();
  });

  it('does not return a run that has not moved for 90s', async () => {
    const stalled = runRow({
      currentSiteStartedAt: new Date(Date.now() - 91_000),
    });
    const { controller, created } = controllerFor(stalled);
    const body = await controller.runHealth();
    expect(body.id).toBe(created.id);
    expect(body.id).not.toBe(stalled.id);
    expect(publishHealth).toHaveBeenCalledWith(created.id);
  });

  it('does not return a claimed run whose start is older than 90s and has no current site', async () => {
    const stalled = runRow({
      currentSiteId: null,
      currentSiteStartedAt: null,
      startedAt: new Date(Date.now() - 91_000),
    });
    const { controller, created } = controllerFor(stalled);
    const body = await controller.runHealth();
    expect(body.id).toBe(created.id);
    expect(publishHealth).toHaveBeenCalledWith(created.id);
  });
});
