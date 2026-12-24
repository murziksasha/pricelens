import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@pricelens/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyConstructorProfile, type ConstructorProfile } from '@pricelens/shared';
import { drainQueuedSearches, groupPriceHistory, listingPriceHistory, refreshNbuRates, runSearch, searchProgress, searchRows } from '../src';
import { dbUrl, makeSite, makeUser, migrate, resetDb, runIntegration } from './helpers';

interface Item {
  title: string;
  path: string;
  price: number;
  currency?: string;
}

/** A marketplace page with schema.org Product blocks, which the extractor reads first. */
function page(items: Item[]) {
  const ld = items.map((item) => ({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.title,
    url: item.path,
    offers: { '@type': 'Offer', price: String(item.price), priceCurrency: item.currency ?? 'UAH', itemCondition: 'UsedCondition' },
  }));
  return `<html><body>${ld.map((node) => `<script type="application/ld+json">${JSON.stringify(node)}</script>`).join('')}</body></html>`;
}

const nbu = (async () =>
  new Response(JSON.stringify([{ cc: 'USD', rate: 41, exchangedate: '28.10.2026' }]), { status: 200 })) as unknown as typeof fetch;

describe.skipIf(!runIntegration)('search engine (integration)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  beforeAll(() => migrate());
  beforeEach(() => resetDb(prisma));
  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
  });

  async function search(siteIds: string[], html: Record<string, string>, query = 'thinkpad') {
    const user = (await prisma.user.findFirst()) ?? (await makeUser(prisma));
    const created = await prisma.search.create({ data: { userId: user.id, query, filters: {}, siteIds, status: 'running', refresh: true } });
    await runSearch(prisma, created.id, { load: async (site) => html[site.id] ?? '' });
    return created.id;
  }

  it('converts USD to UAH, scores against peers and labels the sale source', async () => {
    await refreshNbuRates(prisma, nbu);
    const site = await makeSite(prisma);
    const title = 'Lenovo ThinkPad T480 i5-8350U 16GB 512GB';
    const items: Item[] = [
      { title, path: '/a1', price: 12000 },
      { title, path: '/a2', price: 13000 },
      { title, path: '/a3', price: 14000 },
      { title, path: '/a4', price: 15000 },
      { title, path: '/usd', price: 250, currency: 'USD' },
    ];
    const id = await search([site.id], { [site.id]: page(items) });
    const rows = await searchRows(prisma, id);
    expect(rows).toHaveLength(5);
    const usd = rows.find((row) => row.url.endsWith('/usd'))!;
    expect(usd.priceUah).toBe(10250);
    expect(usd.deal.median).toBe(13500);
    expect(usd.deal.label).toBe('deal');
    expect(usd.expectedSource).toBe('asking_median');
    // 5.5: expected sale 13 500 − costs 0 − default margin 1 500
    expect(usd.buyBelow).toBe(12000);
    expect(usd.daysListed).toBe(0);
    expect(usd.sellerHint).toBeNull();
    expect((await searchProgress(prisma, id)).done).toBe(true);
  });

  it('keeps "for parts" listings out of the working median and prices them separately', async () => {
    const site = await makeSite(prisma);
    const title = 'Dell Latitude 7490 i5-8350U 16GB 256GB';
    const id = await search([site.id], {
      [site.id]: page([
        { title, path: '/w1', price: 14000 },
        { title, path: '/w2', price: 15000 },
        { title, path: '/w3', price: 16000 },
        { title, path: '/w4', price: 17000 },
        { title: `${title} на запчасти`, path: '/p1', price: 4000 },
        { title: `${title} не включается`, path: '/p2', price: 5000 },
      ]),
    });
    const rows = await searchRows(prisma, id);
    const working = rows.find((row) => row.url.endsWith('/w1'))!;
    expect(working.defects).toEqual([]);
    expect(working.deal.median).toBe(16000);
    expect(working.partsRange).toEqual({ min: 4000, max: 5000 });
    const broken = rows.find((row) => row.url.endsWith('/p1'))!;
    expect(broken.defects).toContain('parts');
    expect(broken.expectedSale).toBeNull();
  });

  it('builds a daily median price history for a group', async () => {
    const site = await makeSite(prisma);
    const title = 'Lenovo ThinkPad X280 i5-8250U 8GB 256GB';
    const id = await search([site.id], {
      [site.id]: page([
        { title, path: '/h1', price: 9000 },
        { title, path: '/h2', price: 10000 },
        { title, path: '/h3', price: 11000 },
      ]),
    });
    const rows = await searchRows(prisma, id);
    const groupId = rows[0]!.groupId!;
    // Pretend /h1 was first seen 3 days ago at 12 000 and dropped to 9 000 today.
    const h1 = rows.find((row) => row.url.endsWith('/h1'))!;
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000);
    await prisma.listing.update({ where: { id: h1.listingId }, data: { firstSeenAt: threeDaysAgo } });
    await prisma.listingPrice.create({ data: { listingId: h1.listingId, price: 12000, seenAt: threeDaysAgo } });

    const history = await groupPriceHistory(prisma, groupId, 7);
    expect(history[0]).toMatchObject({ median: 12000, samples: 1 });
    expect(history[history.length - 1]).toMatchObject({ median: 10000, samples: 3 });
    const listing = await listingPriceHistory(prisma, h1.listingId);
    expect(listing!.points.map((point) => point.price)).toEqual([12000, 9000]);
  });

  it('reports a CloudFront block as an error, never caches it, and then reads current OLX pages', async () => {
    const site = await makeSite(prisma);
    const user = await makeUser(prisma, 'olx-user');
    const block = '<H1>403 ERROR</H1>Request blocked. Generated by cloudfront (CloudFront)';
    const olx = readFileSync(path.join(__dirname, '../../adapters/snapshots/olx-live-2026-10.html'), 'utf8');
    const run = async (html: string) => {
      const created = await prisma.search.create({ data: { userId: user.id, query: 'notebook', filters: {}, siteIds: [site.id], status: 'running' } });
      await runSearch(prisma, created.id, { load: async () => html });
      return created.id;
    };
    const blocked = await searchProgress(prisma, await run(block));
    expect(blocked.runs[0]).toMatchObject({ status: 'error', error: 'upstream_blocked' });
    expect(await prisma.searchCache.count()).toBe(0);

    const ok = await run(olx);
    const progress = await searchProgress(prisma, ok);
    expect(progress.runs[0]).toMatchObject({ status: 'complete', resultCount: 4, fromCache: false });
    const rows = await searchRows(prisma, ok);
    expect(rows.map((row) => row.price).sort((a, b) => a - b)).toEqual([600, 6000, 7500, 9999]);
  });

  it('marks a re-post on another site at ±3% but not at +20%', async () => {
    const first = await makeSite(prisma);
    const second = await makeSite(prisma);
    const title = 'HP EliteBook 840 G5 i5-8250U 8GB 256GB SSD';
    await search([first.id], { [first.id]: page([{ title, path: '/orig', price: 10000 }]) });
    await search([second.id], {
      [second.id]: page([
        { title, path: '/repost', price: 10300 },
        { title: `${title} `, path: '/pricier', price: 12000 },
      ]),
    });
    const dups = await prisma.duplicate.findMany({ include: { listing: true } });
    expect(dups.map((dup) => dup.listing.url).some((url) => url.endsWith('/repost'))).toBe(true);
    expect(dups.find((dup) => dup.listing.url.endsWith('/pricier'))).toBeUndefined();
    expect(dups.every((dup) => dup.reason === 'repost')).toBe(true);
  });

  it('stores the seller and does not take a url owned by another site FR-CON-013', async () => {
    const shop = await makeSite(prisma);
    const agg = await makeSite(prisma);
    const shared = 'https://shop.example/laptop-1';
    const shopHtml = JSON.stringify({
      pricelensListings: [{ title: 'Laptop one', price: 10000, currency: 'UAH', url: shared, seller: 'Comfy' }],
    });
    const aggHtml = JSON.stringify({
      pricelensListings: [{ title: 'Laptop one', price: 9000, currency: 'UAH', url: shared, seller: 'Other' }],
    });
    await search([shop.id], { [shop.id]: shopHtml });
    const listing = await prisma.listing.findUnique({ where: { url: shared } });
    expect(listing?.siteId).toBe(shop.id);
    expect(listing?.seller).toBe('Comfy');
    const id = await search([agg.id], { [agg.id]: aggHtml });
    const again = await prisma.listing.findUnique({ where: { url: shared } });
    expect(again?.siteId).toBe(shop.id);
    expect(again?.seller).toBe('Comfy');
    const run = await prisma.searchSiteRun.findFirst({ where: { searchId: id, siteId: agg.id } });
    expect(run).toMatchObject({ status: 'complete', error: 'offer_url_taken', resultCount: 0 });
  });

  it('keeps built-in parsing until a constructor profile is active FR-CON-013', async () => {
    const site = await makeSite(prisma);
    const profile: ConstructorProfile = emptyConstructorProfile('product');
    profile.card.selector = '.card';
    profile.fields.title = { strategies: [{ type: 'css', selector: '.title' }], sample: 'Custom' };
    profile.fields.price = { strategies: [{ type: 'css', selector: '.price' }], sample: '10000' };
    profile.fields.url = { strategies: [{ type: 'css', selector: '.title', attr: 'href' }], sample: '/c' };
    const builtin = '<div class="product"><div class="product__title"><a href="/thinkpad">ThinkPad</a></div><span class="product__price"><b>10 000 грн</b></span></div>';
    const custom = [1, 2, 3, 4, 5]
      .map((n) => `<article class="card"><a class="title" href="/c${n}">Custom ${n}</a><span class="price">${n}0 000 грн</span></article>`)
      .join('');
    const html = `<html><body>${builtin}${custom}</body></html>`;
    await prisma.site.update({
      where: { id: site.id },
      data: { domain: 'click.ua', urlTemplate: 'https://click.ua/search?q={query}', parseRules: { constructor: { ...profile, active: false } } },
    });
    const idle = await search([site.id], { [site.id]: html });
    expect((await searchRows(prisma, idle)).map((row) => row.title)).toContain('ThinkPad');
    await prisma.site.update({ where: { id: site.id }, data: { parseRules: { constructor: { ...profile, active: true } } } });
    const live = await search([site.id], { [site.id]: html });
    const titles = (await searchRows(prisma, live)).map((row) => row.title);
    expect(titles).toHaveLength(5);
    expect(titles.every((title) => title.startsWith('Custom'))).toBe(true);
    await prisma.site.update({ where: { id: site.id }, data: { parseRules: { constructor: { ...profile, active: false } } } });
    const rolled = await search([site.id], { [site.id]: html });
    expect((await searchRows(prisma, rolled)).map((row) => row.title)).toContain('ThinkPad');
  });

  it('marks a search that crashes as failed', async () => {
    const user = await makeUser(prisma);
    // An invalid site id makes Prisma throw inside runSearch (uuid column), i.e. a crash, not a site error.
    const queued = await prisma.search.create({ data: { userId: user.id, query: 'x', filters: {}, siteIds: ['not-a-uuid'], status: 'queued' } });
    await drainQueuedSearches(prisma, async () => '');
    const progress = await searchProgress(prisma, queued.id);
    expect(progress.status).toBe('failed');
    expect(progress.done).toBe(true);
    expect(progress.failed).toBe(true);
  });
});
