import { execSync } from 'node:child_process';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '@pricelens/db';
import { emptyConstructorProfile, type ConstructorProfile } from '@pricelens/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/create-app';

const run = process.env.SKIP_INTEGRATION !== '1';
const url = process.env.DATABASE_URL || 'postgresql://pricelens:pricelens@127.0.0.1:5432/pricelens';

function draftedProfile(): ConstructorProfile {
  const profile = emptyConstructorProfile('product');
  profile.card.selector = '.card';
  profile.fields.title = { strategies: [{ type: 'css', selector: '.title' }], sample: 'Laptop' };
  profile.fields.price = { strategies: [{ type: 'css', selector: '.price' }], sample: '10000' };
  profile.fields.url = { strategies: [{ type: 'css', selector: '.title', attr: 'href' }], sample: '/p' };
  return profile;
}

function page(count: number): string {
  const cards = Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    return `<div class="card"><a class="title" href="/p${n}">Laptop ${n}</a><span class="price">${n}0 000 грн</span></div>`;
  }).join('');
  return `<html><body>${cards}</body></html>`;
}

describe.skipIf(!run)('constructor API FR-CON-011', () => {
  let app: INestApplication;
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  let token = '';

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.LAN_ONLY = 'false';
    execSync('pnpm exec prisma migrate deploy', {
      cwd: path.join(__dirname, '../../../packages/db'),
      env: process.env,
      stdio: 'ignore',
    });
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        saved_links, saved_folders, browser_shots, heal_proposals, audit_log, telegram_codes, telegram_links,
        notifications, purchases, duplicates, listing_notes, listing_marks, visits,
        search_results, product_listings, products, listing_prices, listings,
        schedule_runs, template_schedules, search_templates, search_cache, search_site_runs,
        searches, user_site_selection, site_health, health_runs, site_config_versions, site_group_members,
        site_groups, sessions, settings, sites, users
      RESTART IDENTITY CASCADE
    `);
    await prisma.user.create({
      data: {
        login: 'admin',
        passwordHash: await hashPassword('test-password-123'),
        role: 'admin',
        language: 'en',
        theme: 'system',
      },
    });
    app = await createApp();
    const login = await request(app.getHttpServer()).post('/api/auth/login').send({ login: 'admin', password: 'test-password-123' });
    token = login.body.token as string;
  });

  afterAll(async () => {
    await app?.close();
    await prisma.$disconnect();
  });

  function auth() {
    return { authorization: `Bearer ${token}` };
  }

  it('detects fixed params, previews saved HTML, confirms five rows and rolls back', async () => {
    const detected = await request(app.getHttpServer())
      .post('/api/admin/constructor/detect')
      .set(auth())
      .send({ url: 'https://shop.test/search?q=ноутбук&sort=price', token: 'ноутбук' });
    expect(detected.status).toBe(201);
    expect(detected.body.staticParams).toEqual([{ name: 'sort', value: 'price' }]);
    expect(detected.body.template).toContain('{query}');

    const profile = draftedProfile();
    const preview = await request(app.getHttpServer())
      .post('/api/admin/constructor/preview')
      .set(auth())
      .send({ url: 'https://shop.test/search?q={query}', token: 'ноутбук', domain: 'shop.test', html: page(5), profile });
    expect(preview.status).toBe(201);
    expect(preview.body.ready).toBe(true);
    expect(preview.body.items).toHaveLength(5);

    const short = await request(app.getHttpServer())
      .post('/api/admin/constructor/preview')
      .set(auth())
      .send({ url: 'https://shop.test/search?q={query}', domain: 'shop.test', html: page(4), profile });
    expect(short.body.ready).toBe(false);
    expect(short.body.items).toHaveLength(4);

    const saved = await request(app.getHttpServer())
      .post('/api/admin/constructor/save')
      .set(auth())
      .send({ name: 'Shop', domain: 'shop.test', urlTemplate: 'https://shop.test/search?q={query}', profile });
    expect(saved.status).toBe(201);
    const siteId = saved.body.id as string;
    expect(saved.body.parseRules.constructor.active).toBe(false);

    const empty = await request(app.getHttpServer())
      .post('/api/admin/constructor/save')
      .set(auth())
      .send({ name: 'Empty', domain: 'empty.test', urlTemplate: 'https://empty.test/search', parseRules: {} });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('validation_error');

    const early = await request(app.getHttpServer())
      .post(`/api/admin/constructor/${siteId}/confirm`)
      .set(auth())
      .send({ html: page(4), url: 'https://shop.test/search?q={query}', token: 'ноутбук' });
    expect(early.status).toBe(400);
    expect(early.body.error).toBe('preview_not_ready');

    const confirmed = await request(app.getHttpServer())
      .post(`/api/admin/constructor/${siteId}/confirm`)
      .set(auth())
      .send({ html: page(5), url: 'https://shop.test/search?q={query}', token: 'ноутбук' });
    expect(confirmed.status).toBe(201);
    const active = await prisma.site.findUnique({ where: { id: siteId } });
    expect((active?.parseRules as { constructor: { active: boolean } }).constructor.active).toBe(true);

    const assigned = await request(app.getHttpServer())
      .post('/api/admin/constructor/assign')
      .set(auth())
      .send({ field: 'price', sample: '10 000 грн', selector: 'span.price', html: page(3), profile });
    expect(assigned.status).toBe(201);
    expect(assigned.body.card.selector).toBe('div.card');

    const rolled = await request(app.getHttpServer()).post(`/api/admin/constructor/${siteId}/rollback`).set(auth()).send({});
    expect(rolled.status).toBe(201);
    const restored = await prisma.site.findUnique({ where: { id: siteId } });
    expect((restored?.parseRules as { constructor: { active: boolean } }).constructor.active).toBe(false);
  });
});
