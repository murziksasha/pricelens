import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  audit,
  latestRateInfo,
  createBackup,
  deleteAllBackups,
  deleteBackup,
  detectQueryParam,
  expandSearchTemplate,
  templateFromResultsUrl,
  healFromHtml,
  healthRunIsStale,
  listBackups,
  pruneAuditLog,
  readBackup,
  readSettings,
  restoreBackup,
  saveUploadedBackup,
} from '@pricelens/pipeline';
import type { Request, Response } from 'express';
import { AdminGuard } from '../auth';
import { getLoader } from '../loader';
import { assertPublicHttpUrl, assignConstructorField, listingsForSite, looksBlockedPage, type AssignField } from '@pricelens/adapters';
import { createRequire } from 'node:module';
import {
  applyStaticParams,
  auditRetention,
  backupPolicy,
  constructorDraftSchema,
  constructorProfileFrom,
  constructorProfileSchema,
  constructorSaveSchema,
  profileRequestHeaders,
  retentionSettingsInvalid,
  staticParamConflicts,
  staticParamsFromUrl,
  type ConstructorProfile,
} from '@pricelens/shared';
import { PrismaService } from '../prisma.service';
import { requireConfirm } from '../confirm';
import { userOf } from '../http';

const HEALTH_SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nodeRequire = createRequire(__filename);

function profileAudit(profile: ConstructorProfile) {
  return { rowKind: profile.rowKind, active: profile.active, engine: profile.fetch.engine };
}

async function openWithBrowser(url: string, profile: ConstructorProfile): Promise<string | null> {
  let playwright: { chromium: { launch: (opts: { headless: boolean }) => Promise<{ newPage: (opts?: object) => Promise<any>; close: () => Promise<void> }> } };
  try {
    playwright = nodeRequire('playwright');
  } catch {
    return null;
  }
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const headers = profileRequestHeaders(profile);
    if (Object.keys(headers).length) await page.setExtraHTTPHeaders(headers);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    if (profile.fetch.waitForSelector) {
      await page.waitForSelector(profile.fetch.waitForSelector, { timeout: Math.min(15_000, Math.max(profile.fetch.waitMs, 1000)) }).catch(() => undefined);
    }
    if (profile.fetch.waitMs > 0) await new Promise((resolve) => setTimeout(resolve, profile.fetch.waitMs));
    return await page.content();
  } finally {
    await browser.close();
  }
}

function presentHealthRun(run: {
  id: string;
  status: string;
  total: number;
  done: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  siteIds: string[];
  currentSiteId: string | null;
  currentSiteStartedAt: Date | null;
  error: string | null;
}) {
  return {
    id: run.id,
    status: run.status,
    total: run.total,
    done: run.done,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    createdAt: run.createdAt,
    siteIds: run.siteIds,
    currentSiteId: run.currentSiteId,
    currentSiteStartedAt: run.currentSiteStartedAt,
    error: run.error,
    cancelable: run.siteIds.length > 1 && (run.status === 'queued' || run.status === 'running'),
  };
}

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('settings')
  async settings() {
    const settings = await readSettings(this.prisma);
    const secret = (value: unknown) => (value ? '***' : '');
    return {
      ...settings,
      google_api_key: secret(settings.google_api_key),
      telegram_bot_token: secret(settings.telegram_bot_token),
      smtp_password: secret(settings.smtp_password),
      fx_rates: await latestRateInfo(this.prisma),
    };
  }

  @Put('settings')
  async saveSettings(@Req() req: Request, @Body() body: Record<string, unknown>) {
    if (retentionSettingsInvalid(body)) throw new HttpException({ error: 'invalid_settings' }, 400);
    const current = await readSettings(this.prisma);
    for (const [key, value] of Object.entries(body)) {
      if (key === 'backup_keep') continue;
      if (value === '***' || key === 'fx_rates') continue;
      const stored =
        key === 'google_api_key' || key === 'telegram_bot_token' || key === 'smtp_password'
          ? value || current[key]
          : value;
      await this.prisma.setting.upsert({ where: { key }, create: { key, value: stored as object }, update: { value: stored as object } });
    }
    await audit(this.prisma, userOf(req).id, 'settings.update', 'settings');
    return { ok: true };
  }

  @Get('audit')
  async auditLog() {
    const settings = await readSettings(this.prisma);
    const retention = auditRetention(settings);
    await pruneAuditLog(this.prisma, retention.keepDays, retention.keepCount);
    const rows = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        action: true,
        entity: true,
        entityId: true,
        actor: { select: { login: true } },
      },
    });
    return rows;
  }

  @Post('audit/clear')
  async clearAudit(@Req() req: Request, @Body() body: { confirm?: boolean }) {
    requireConfirm(body?.confirm);
    const removed = await this.prisma.auditLog.count();
    await this.prisma.auditLog.deleteMany();
    await audit(this.prisma, userOf(req).id, 'audit.clear', 'audit', null, { removed });
    return { removed };
  }

  @Get('health')
  async health() {
    const sites = await this.prisma.site.findMany({ orderBy: { name: 'asc' } });
    const since = new Date(Date.now() - 7 * 86_400_000);
    const checks = await this.prisma.siteHealth.findMany({ where: { checkedAt: { gte: since } } });
    const siteRows = sites.map((site) => {
      const rows = checks.filter((check) => check.siteId === site.id);
      const latest = rows.sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())[0];
      const ok = rows.filter((row) => row.status === 'green').length;
      return {
        siteId: site.id,
        name: site.name,
        enabled: site.enabled,
        status: latest?.status ?? 'unknown',
        lastError: latest?.error ?? null,
        latencyMs: latest?.latencyMs ?? null,
        successRate: rows.length ? ok / rows.length : null,
        checkedAt: latest?.checkedAt ?? null,
      };
    });
    const latestRun = await this.prisma.healthRun.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    return {
      sites: siteRows,
      run: latestRun ? presentHealthRun(latestRun) : null,
    };
  }

  @Post('health/run')
  async runHealth(@Body() body?: { siteId?: unknown }) {
    // FR-REL-006
    let only: string | null = null;
    if (body && body.siteId != null) {
      if (typeof body.siteId !== 'string' || !HEALTH_SITE_ID.test(body.siteId)) {
        throw new HttpException({ error: 'not_found' }, 404);
      }
      const site = await this.prisma.site.findUnique({ where: { id: body.siteId }, select: { id: true } });
      if (!site) throw new HttpException({ error: 'not_found' }, 404);
      only = site.id;
    }
    const thirtyMinAgo = new Date(Date.now() - 30 * 60_000);
    const inProgress = await this.prisma.healthRun.findFirst({
      where: {
        status: { in: ['queued', 'running', 'canceling'] },
        createdAt: { gte: thirtyMinAgo },
      },
      orderBy: { createdAt: 'desc' },
    });
    // A run that is still moving inside 90s is reused. A claimed run with no
    // progress for longer than that is not, so Check now can queue a fresh one (FR-REL-006).
    if (inProgress && !healthRunIsStale(inProgress)) return presentHealthRun(inProgress);
    const siteIds = only
      ? [only]
      : (
          await this.prisma.site.findMany({
            where: { enabled: true },
            orderBy: { name: 'asc' },
            select: { id: true },
          })
        ).map((site) => site.id);
    if (!only && siteIds.length === 0) throw new HttpException({ error: 'no_sites' }, 409);
    const run = await this.prisma.healthRun.create({
      data: {
        status: 'queued',
        total: siteIds.length,
        done: 0,
        siteIds,
      },
    });
    const { publishHealth } = await import('../queue');
    await publishHealth(run.id);
    return presentHealthRun(run);
  }

  @Post('health/cancel')
  async cancelHealth() {
    // FR-REL-006
    const active = await this.prisma.healthRun.findFirst({
      where: { status: { in: ['queued', 'running', 'canceling'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!active) throw new HttpException({ error: 'health_run_not_active' }, 409);
    if (active.status === 'canceling') return presentHealthRun(active);
    if (active.siteIds.length <= 1) throw new HttpException({ error: 'health_run_not_cancelable' }, 409);
    if (active.status === 'queued') {
      const stopped = await this.prisma.healthRun.updateMany({
        where: { id: active.id, status: 'queued' },
        data: {
          status: 'cancelled',
          finishedAt: new Date(),
          currentSiteId: null,
          currentSiteStartedAt: null,
        },
      });
      if (stopped.count === 0) {
        await this.prisma.healthRun.updateMany({
          where: { id: active.id, status: 'running' },
          data: { status: 'canceling' },
        });
      }
    } else {
      await this.prisma.healthRun.updateMany({
        where: { id: active.id, status: 'running' },
        data: { status: 'canceling' },
      });
    }
    const fresh = await this.prisma.healthRun.findUnique({ where: { id: active.id } });
    if (!fresh) throw new HttpException({ error: 'health_run_not_active' }, 409);
    return presentHealthRun(fresh);
  }

  @Get('backups')
  async backups() {
    const settings = await readSettings(this.prisma);
    const policy = backupPolicy(settings);
    const files = await listBackups(process.env.BACKUP_DIR || './backups');
    return {
      files,
      totalBytes: files.reduce((sum, file) => sum + file.size, 0),
      autoDays: policy.autoDays,
      manualDays: policy.manualDays,
      floor: policy.floor,
      safetyKeep: policy.safetyKeep,
    };
  }

  @Post('backups')
  async backupNow(@Req() req: Request) {
    const settings = await readSettings(this.prisma);
    const name = await createBackup(
      process.env.BACKUP_DIR || './backups',
      process.env.DATABASE_URL || '',
      'manual',
      backupPolicy(settings),
    );
    await audit(this.prisma, userOf(req).id, 'backup.create', 'backup', name);
    return { name };
  }

  @Post('backups/delete-all')
  async deleteAll(@Req() req: Request, @Body() body: { confirm?: boolean }) {
    requireConfirm(body?.confirm);
    const names = await deleteAllBackups(process.env.BACKUP_DIR || './backups');
    await audit(this.prisma, userOf(req).id, 'backup.delete_all', 'backup', null, { names });
    return { names };
  }

  @Get('backups/:name')
  async download(@Param('name') name: string, @Res() res: Response) {
    const body = await readBackup(process.env.BACKUP_DIR || './backups', name);
    res.setHeader('content-disposition', `attachment; filename="${name}"`);
    res.send(body);
  }

  @Delete('backups/:name')
  async removeBackup(@Req() req: Request, @Param('name') name: string) {
    await deleteBackup(process.env.BACKUP_DIR || './backups', name);
    await audit(this.prisma, userOf(req).id, 'backup.delete', 'backup', name);
    return { ok: true };
  }

  @Post('backups/:name/restore')
  async restore(@Req() req: Request, @Param('name') name: string, @Body() body: { confirm?: boolean }) {
    requireConfirm(body?.confirm);
    const settings = await readSettings(this.prisma);
    await restoreBackup(process.env.BACKUP_DIR || './backups', process.env.DATABASE_URL || '', name, backupPolicy(settings));
    await audit(this.prisma, userOf(req).id, 'backup.restore', 'backup', name);
    return { ok: true };
  }

  @Post('backups/upload')
  async upload(@Req() req: Request) {
    const raw = req.body as Buffer;
    const name = String(req.headers['x-backup-name'] || 'upload.dump');
    const settings = await readSettings(this.prisma);
    const stored = await saveUploadedBackup(process.env.BACKUP_DIR || './backups', name, raw, backupPolicy(settings));
    await audit(this.prisma, userOf(req).id, 'backup.upload', 'backup', stored);
    return { name: stored };
  }

  @Post('constructor/detect')
  detect(@Body() body: { url: string; token: string }) {
    const token = body.token || 'test123';
    const found = templateFromResultsUrl(body.url || '', token);
    return {
      param: found.param ?? detectQueryParam(body.url || '', token),
      template: found.template,
      staticParams: staticParamsFromUrl(body.url || '', token),
    };
  }

  @Post('constructor/preview')
  async preview(@Body() body: { url?: string; html?: string; token?: string; domain?: string; profile?: unknown }) {
    const profile = this.parsePreviewProfile(body.profile, body.url || '');
    return this.previewProfile(body, profile);
  }

  @Post('constructor/assign')
  assign(@Body() body: { field?: AssignField; sample?: string; text?: string; selector?: string; html?: string; profile?: unknown }) {
    const profile = constructorProfileSchema.safeParse(body.profile);
    if (!profile.success || !body.html || !body.selector || !body.field) throw new HttpException({ error: 'validation_error' }, 400);
    try {
      return assignConstructorField({
        html: body.html,
        field: body.field,
        sample: body.sample || body.text || '',
        selector: body.selector,
        profile: profile.data,
      });
    } catch {
      throw new HttpException({ error: 'validation_error' }, 400);
    }
  }

  @Post('constructor/save')
  async save(@Req() req: Request, @Body() body: unknown) {
    const parsed = constructorSaveSchema.safeParse(body);
    if (!parsed.success) throw new HttpException({ error: 'validation_error' }, 400);
    const profile: ConstructorProfile = { ...parsed.data.profile, active: false };
    const parseRules = { constructor: profile };
    const site = await this.prisma.site.create({
      data: {
        key: parsed.data.key || `custom-${Date.now()}`,
        name: parsed.data.name,
        domain: parsed.data.domain,
        mode: 'native',
        urlTemplate: parsed.data.urlTemplate,
        parseRules,
        enabled: true,
        regionTags: [],
      },
    });
    await this.prisma.siteConfigVersion.create({
      data: {
        siteId: site.id,
        version: 1,
        config: this.profileConfig(site, profile),
        createdBy: userOf(req).id,
      },
    });
    await audit(this.prisma, userOf(req).id, 'site.construct', 'site', site.id, profileAudit(profile));
    return site;
  }

  @Put('constructor/:siteId/profile')
  async saveProfile(@Req() req: Request, @Param('siteId') siteId: string, @Body() body: unknown) {
    const site = await this.prisma.site.findUnique({ where: { id: siteId } });
    if (!site) throw new HttpException({ error: 'not_found' }, 404);
    const parsed = constructorDraftSchema.safeParse(body);
    if (!parsed.success) throw new HttpException({ error: 'validation_error' }, 400);
    const template = parsed.data.urlTemplate ?? site.urlTemplate;
    if (!template.includes('{query}')) throw new HttpException({ error: 'validation_error' }, 400);
    if (staticParamConflicts(template, parsed.data.profile.fetch.staticParams)) {
      throw new HttpException({ error: 'static_param_conflicts' }, 400);
    }
    const profile: ConstructorProfile = { ...parsed.data.profile, active: false };
    const parseRules = { ...(site.parseRules as object), constructor: profile };
    const version = await this.nextVersion(site.id, site.currentVersion);
    const updated = await this.prisma.site.update({
      where: { id: site.id },
      data: {
        name: parsed.data.name ?? site.name,
        domain: parsed.data.domain ?? site.domain,
        urlTemplate: template,
        parseRules,
        currentVersion: version,
      },
    });
    await this.prisma.siteConfigVersion.create({
      data: { siteId: site.id, version, config: this.profileConfig(updated, profile), createdBy: userOf(req).id },
    });
    await audit(this.prisma, userOf(req).id, 'site.profile', 'site', site.id, profileAudit(profile));
    return updated;
  }

  @Post('constructor/:siteId/confirm')
  async confirm(@Req() req: Request, @Param('siteId') siteId: string, @Body() body: { url?: string; html?: string; token?: string }) {
    const site = await this.prisma.site.findUnique({ where: { id: siteId } });
    if (!site) throw new HttpException({ error: 'not_found' }, 404);
    const stored = constructorProfileFrom(site.parseRules);
    if (!stored) throw new HttpException({ error: 'validation_error' }, 400);
    const preview = await this.previewProfile(
      { url: body.url || site.urlTemplate, html: body.html, token: body.token || 'ноутбук', domain: site.domain },
      stored,
    );
    if (preview.error === 'blocked_url') throw new HttpException({ error: 'blocked_url' }, 400);
    if (!preview.ready) throw new HttpException({ error: 'preview_not_ready' }, 400);
    const profile: ConstructorProfile = { ...stored, active: true };
    const version = await this.nextVersion(site.id, site.currentVersion);
    const updated = await this.prisma.site.update({
      where: { id: site.id },
      data: {
        parseRules: { ...(site.parseRules as object), constructor: profile },
        enabled: profile.search.enabled,
        pollIntervalMinutes: profile.search.pollIntervalMinutes,
        defaultCondition: profile.search.defaultCondition,
        useBrowser: profile.fetch.engine === 'browser',
        currentVersion: version,
      },
    });
    await this.prisma.siteConfigVersion.create({
      data: { siteId: site.id, version, config: this.profileConfig(updated, profile), createdBy: userOf(req).id },
    });
    await audit(this.prisma, userOf(req).id, 'site.profile', 'site', site.id, profileAudit(profile));
    return { site: updated, ready: true, items: preview.items.length };
  }

  @Post('constructor/:siteId/rollback')
  async rollbackProfile(@Req() req: Request, @Param('siteId') siteId: string) {
    const site = await this.prisma.site.findUnique({ where: { id: siteId } });
    if (!site) throw new HttpException({ error: 'not_found' }, 404);
    const versions = await this.prisma.siteConfigVersion.findMany({ where: { siteId }, orderBy: { version: 'desc' }, take: 2 });
    const previous = versions[1];
    const version = await this.nextVersion(site.id, site.currentVersion);
    if (!previous) {
      const rules = { ...(site.parseRules as Record<string, unknown>) };
      const current = constructorProfileFrom(rules);
      if (current) rules['constructor'] = { ...current, active: false };
      const updated = await this.prisma.site.update({
        where: { id: site.id },
        data: { parseRules: rules as object, currentVersion: version },
      });
      const profile = constructorProfileFrom(updated.parseRules);
      await this.prisma.siteConfigVersion.create({
        data: {
          siteId: site.id,
          version,
          config: (profile ? this.profileConfig(updated, profile) : { parseRules: rules }) as object,
          createdBy: userOf(req).id,
        },
      });
      await audit(this.prisma, userOf(req).id, 'site.rollback', 'site', site.id, { active: false });
      return updated;
    }
    const config = (previous.config ?? {}) as Record<string, unknown>;
    const parseRules =
      config.parseRules && typeof config.parseRules === 'object'
        ? { ...(config.parseRules as Record<string, unknown>) }
        : {};
    const storedProfile = parseRules['constructor'];
    if (!constructorProfileFrom(parseRules) && storedProfile && typeof storedProfile === 'object') {
      parseRules['constructor'] = { ...(storedProfile as object), active: false };
    }
    const updated = await this.prisma.site.update({
      where: { id: site.id },
      data: {
        name: typeof config.name === 'string' ? config.name : site.name,
        domain: typeof config.domain === 'string' ? config.domain : site.domain,
        urlTemplate: typeof config.urlTemplate === 'string' ? config.urlTemplate : site.urlTemplate,
        enabled: typeof config.enabled === 'boolean' ? config.enabled : site.enabled,
        pollIntervalMinutes: typeof config.pollIntervalMinutes === 'number' ? config.pollIntervalMinutes : site.pollIntervalMinutes,
        defaultCondition: typeof config.defaultCondition === 'string' ? config.defaultCondition : site.defaultCondition,
        useBrowser: typeof config.useBrowser === 'boolean' ? config.useBrowser : site.useBrowser,
        parseRules: parseRules as object,
        currentVersion: version,
      },
    });
    await this.prisma.siteConfigVersion.create({
      data: { siteId: site.id, version, config: previous.config as object, createdBy: userOf(req).id },
    });
    await audit(this.prisma, userOf(req).id, 'site.rollback', 'site', site.id, { version: previous.version });
    return updated;
  }

  private parsePreviewProfile(raw: unknown, template: string): ConstructorProfile | null {
    if (raw == null) return null;
    const parsed = constructorProfileSchema.safeParse(raw);
    if (!parsed.success) throw new HttpException({ error: 'validation_error' }, 400);
    if (template && staticParamConflicts(template, parsed.data.fetch.staticParams)) {
      throw new HttpException({ error: 'static_param_conflicts' }, 400);
    }
    return parsed.data;
  }

  private async previewProfile(
    body: { url?: string; html?: string; token?: string; domain?: string },
    profile: ConstructorProfile | null,
  ) {
    const token = body.token || 'test123';
    let pageUrl = body.url ? expandSearchTemplate(body.url, token) : '';
    if (profile && pageUrl) pageUrl = applyStaticParams(pageUrl, profile.fetch.staticParams);
    let html = body.html ?? '';
    if (!html && pageUrl) {
      try {
        await assertPublicHttpUrl(pageUrl);
      } catch {
        return { html: '', items: [], dropped: {}, ready: false, url: pageUrl, error: 'blocked_url' };
      }
      try {
        if (profile?.fetch.engine === 'browser') {
          const rendered = await openWithBrowser(pageUrl, profile);
          if (rendered == null) return { html: '', items: [], dropped: {}, ready: false, url: pageUrl, error: 'browser_unavailable' };
          html = rendered;
        } else {
          html = await getLoader()(
            {
              id: 'preview',
              key: 'preview',
              maxConcurrency: 1,
              minDelayMs: 0,
              pausedUntil: null,
              headers: profile ? profileRequestHeaders(profile) : undefined,
            },
            pageUrl,
          );
        }
      } catch (error) {
        const code = error instanceof Error ? error.message : 'upstream_error';
        return { html: '', items: [], dropped: {}, ready: false, url: pageUrl, error: code };
      }
    }
    let domain = body.domain?.trim() || '';
    if (!domain) {
      try {
        domain = new URL(pageUrl || body.url || 'https://preview.local').hostname;
      } catch {
        domain = 'preview.local';
      }
    }
    let extracted: { items: ReturnType<typeof listingsForSite>['items']; dropped: Record<string, number> };
    try {
      extracted = profile
        ? listingsForSite(html, { domain, parseRules: { constructor: profile } }, { forceProfile: true })
        : listingsForSite(html, { domain });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'profile_invalid';
      return { html, items: [], dropped: {}, ready: false, url: pageUrl, error: code };
    }
    const ready = extracted.items.length >= 5;
    const blocked = extracted.items.length === 0 && html.length > 0 && looksBlockedPage(html);
    return {
      html,
      items: extracted.items,
      dropped: extracted.dropped,
      ready,
      url: pageUrl,
      error: blocked ? 'upstream_blocked' : null,
    };
  }

  private profileConfig(
    site: {
      name: string;
      domain: string;
      urlTemplate: string;
      enabled: boolean;
      pollIntervalMinutes: number;
      defaultCondition: string;
      useBrowser: boolean;
      parseRules: unknown;
    },
    profile: ConstructorProfile,
  ) {
    return {
      name: site.name,
      domain: site.domain,
      urlTemplate: site.urlTemplate,
      enabled: site.enabled,
      pollIntervalMinutes: site.pollIntervalMinutes,
      defaultCondition: site.defaultCondition,
      useBrowser: site.useBrowser,
      parseRules: { ...(site.parseRules as object), constructor: profile },
    };
  }

  private async nextVersion(siteId: string, current: number) {
    const max = await this.prisma.siteConfigVersion.aggregate({ where: { siteId }, _max: { version: true } });
    return Math.max(current, max._max.version ?? 0) + 1;
  }

  @Get('constructor/proposals')
  proposals() {
    return this.prisma.healProposal.findMany({ where: { status: 'pending' }, orderBy: { createdAt: 'desc' } });
  }

  @Post('constructor/proposals/:id/approve')
  async approve(@Req() req: Request, @Param('id') id: string) {
    const proposal = await this.prisma.healProposal.update({ where: { id }, data: { status: 'approved' } });
    const site = await this.prisma.site.findUnique({ where: { id: proposal.siteId } });
    const rules = (site?.parseRules ?? {}) as Record<string, unknown>;
    rules[proposal.field] = proposal.diff;
    await this.prisma.site.update({ where: { id: proposal.siteId }, data: { parseRules: rules as object } });
    await audit(this.prisma, userOf(req).id, 'site.heal', 'site', proposal.siteId);
    return proposal;
  }

  @Post('constructor/heal')
  heal(@Body() body: { html: string; css: string }) {
    return healFromHtml(body.html, body.css) ?? { proposal: null };
  }

  @Post('constructor/screenshot')
  async screenshot(@Body() body: { url?: unknown; siteId?: unknown }) {
    if (typeof body?.url !== 'string' || body.url.length > 2000) throw new HttpException({ error: 'validation_error' }, 400);
    try {
      await assertPublicHttpUrl(body.url);
    } catch {
      throw new HttpException({ error: 'blocked_url' }, 400);
    }
    const siteId = typeof body.siteId === 'string' ? body.siteId : undefined;
    return this.prisma.browserShot.create({ data: { url: body.url, siteId, status: 'queued' } });
  }
}
