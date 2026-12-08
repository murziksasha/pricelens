import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const en = JSON.parse(readFileSync(new URL('../../../packages/shared/src/i18n/en.json', import.meta.url), 'utf8'));

function listing(index: number) {
  const grouped = index < 65;
  return {
    listingId: `id-${index}`,
    title: `Latitude ${index}`,
    price: 10000 + index,
    currency: 'UAH',
    priceUah: 10000 + index,
    url: `https://example.test/${index}`,
    siteName: 'OLX',
    location: 'Odesa',
    condition: 'used',
    imageUrl: null,
    visited: null,
    mark: null,
    duplicateOf: index === 2 ? 'id-1' : null,
    priceDropped: false,
    priceDrop: null,
    daysListed: index,
    sellerHint: null,
    buyBelow: null,
    deal: { label: 'insufficient', score: null },
    profit: null,
    expectedSource: 'none',
    expectedSamples: 0,
    groupName: grouped ? 'Dell Latitude 7490' : null,
    groupId: grouped ? 'g1' : null,
    newRange: { min: 20000, max: 24000 },
    usedRange: { min: 8000, max: 15000 },
    defects: [],
    partsRange: null,
    bought: null,
    priceHint: null,
    specs: { cpu: 'i7-8650U', ramGb: 16, storageGb: 512 },
    seller: 'Ivan',
  };
}

const rows = Array.from({ length: 70 }, (_, index) => listing(index));

test('search desk groups the full result and reopens a saved search', async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (path === '/api/auth/me' && method === 'GET') {
      await route.fulfill({ json: { id: 'u1', login: 'admin', role: 'admin', language: 'en', theme: 'light' } });
      return;
    }
    if (path === '/api/notifications/unread') {
      await route.fulfill({ json: { count: 0 } });
      return;
    }
    if (path === '/api/me/sites') {
      await route.fulfill({
        json: {
          sites: [
            { id: 's1', name: 'OLX', selected: true, enabled: true, health: 'green' },
            { id: 's2', name: 'Rozetka', selected: true, enabled: true, health: 'paused' },
          ],
          groups: [],
        },
      });
      return;
    }
    if (path === '/api/searches/search-1' && method === 'GET') {
      await route.fulfill({
        json: {
          done: true,
          failed: false,
          query: 'latitude 7490',
          filters: { priceMin: 5000, priceMax: null, condition: 'used', city: 'Odesa' },
          siteIds: ['s1'],
          runs: [{ siteName: 'OLX', status: 'complete', error: null }],
          rows,
        },
      });
      return;
    }
    if (path.startsWith('/api/groups/') || path.includes('/mark') || path.includes('/visit')) {
      await route.fulfill({ json: path.includes('/price-history') ? [] : { ok: true } });
      return;
    }
    await route.fulfill({ status: 404, json: { error: 'not_mocked', path } });
  });

  await page.goto('/?rerun=search-1');
  await expect(page.locator('[data-testid="search"]')).toHaveValue('latitude 7490');
  await expect(page.locator('[data-testid="result-row"]')).toHaveCount(70);
  await expect(page.locator('[data-testid="group-head"]').first()).toContainText('Dell Latitude 7490');
  await expect(page.locator('[data-testid="group-head"]').first()).toContainText('i7-8650U');
  await expect(page.locator('[data-testid="group-head"]').first()).toContainText(en['groups.rangeNew']);
  await expect(page.getByText(en['results.vsNewCheaper'].replace('{percent}', '50')).first()).toBeVisible();
  await expect(page.locator('.health.green')).toHaveAttribute('title', en['sites.health.green']);
  await expect(page.locator('.health.paused')).toHaveAttribute('title', en['sites.health.paused']);
  await expect(page.locator('[data-testid="site-OLX"]')).toBeChecked();
  await expect(page.locator('[data-testid="site-Rozetka"]')).not.toBeChecked();

  await page.locator('.table-wrap').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(page.getByText('Latitude 69')).toBeAttached();

  await page.locator(`[aria-label="${en['results.sort']}"]`).selectOption('days');
  await expect(page.locator('[data-testid="result-row"]').first()).toContainText('Latitude 64');

  await page.locator('[data-testid="group-head"]').first().click();
  await page.keyboard.press('r');
  await expect(page.locator('[data-testid="result-row"]').first()).toContainText(en['marks.rejected']);
  await page.getByLabel(en['results.hideRejected']).check();
  await expect(page.locator('[data-testid="result-row"]')).toHaveCount(69);
  await page.getByLabel(en['results.hideDuplicates']).check();
  await expect(page.locator('[data-testid="result-row"]')).toHaveCount(68);

  await page.locator('[data-testid="result-row"]').first().getByRole('checkbox').check();
  await page.getByRole('button', { name: en['compare.title'] }).click();
  await expect(page.locator('.drawer')).toContainText(en['specs.cpu']);
  await expect(page.locator('.drawer')).toContainText('i7-8650U');
  await expect(page.locator('.drawer')).not.toContainText('"cpu"');
});
