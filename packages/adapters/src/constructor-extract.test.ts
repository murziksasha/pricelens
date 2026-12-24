import { describe, expect, it } from 'vitest';
import { emptyConstructorProfile, type ConstructorProfile } from '@pricelens/shared';
import { assignConstructorField, listingsForSite } from './constructor-extract';

function css(selector: string, sample: string, attr?: string) {
  return { strategies: [attr ? { type: 'css' as const, selector, attr } : { type: 'css' as const, selector }], sample };
}

function profile(kind: ConstructorProfile['rowKind'], patch?: Partial<ConstructorProfile>): ConstructorProfile {
  const next = emptyConstructorProfile(kind);
  next.active = true;
  next.card.selector = '.card';
  next.fields.title = css('.title', 'Laptop');
  next.fields.price = css('.price', '1000');
  next.fields.url = css('.title', '/p', 'href');
  if (kind === 'offer') next.fields.seller = css('.seller', 'Shop');
  return { ...next, ...patch, fields: { ...next.fields, ...patch?.fields }, price: { ...next.price, ...patch?.price } };
}

function cards(rows: string): string {
  return `<html><body>${rows}</body></html>`;
}

function product(title: string, href: string, price: string, extra = ''): string {
  return `<div class="card"><a class="title" href="${href}">${title}</a><span class="price">${price}</span>${extra}</div>`;
}

describe('listingsForSite FR-CON-013', () => {
  it('reads product cards and keeps the link on the site', () => {
    const html = cards([1, 2, 3, 4, 5].map((n) => product(`Laptop ${n}`, `/p${n}`, `${n}0 000 грн`)).join(''));
    const page = listingsForSite(html, { domain: 'shop.test', parseRules: { constructor: profile('product') } });
    expect(page.items).toHaveLength(5);
    expect(page.items[0]).toMatchObject({ title: 'Laptop 1', price: 10000, currency: 'UAH' });
    expect(page.items[0]!.url).toBe('https://shop.test/p1');
  });

  it('keeps an offer link on another domain when the seller is present', () => {
    const html = cards(product('Laptop', 'https://comfy.ua/p', '19 999 грн', '<span class="seller">Comfy</span>'));
    const page = listingsForSite(html, { domain: 'price.ua', parseRules: { constructor: profile('offer') } });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ url: 'https://comfy.ua/p', seller: 'Comfy' });
  });

  it('drops a product link that leaves the site', () => {
    const html = cards(product('Laptop', 'https://evil.test/p', '19 999 грн'));
    const page = listingsForSite(html, { domain: 'shop.test', parseRules: { constructor: profile('product') } });
    expect(page.items).toHaveLength(0);
    expect(page.dropped.bad_url).toBe(1);
  });

  it('drops a struck price, a від prefix, a price outside the range, and an excluded phrase', () => {
    const rules = profile('product');
    const struck = listingsForSite(cards(product('Old', '/p', '25 000 грн').replace('<span class="price">', '<s class="price">').replace('</span>', '</s>')), {
      domain: 'shop.test',
      parseRules: { constructor: rules },
    });
    expect(struck.dropped.struck).toBe(1);
    const from = listingsForSite(cards(product('From', '/p', 'від 25 000 грн')), {
      domain: 'shop.test',
      parseRules: { constructor: rules },
    });
    expect(from.dropped.from_prefix).toBe(1);
    const range = listingsForSite(cards(product('Cheap', '/p', '100 грн')), {
      domain: 'shop.test',
      parseRules: { constructor: profile('product', { price: { ...rules.price, min: 1000, max: null } }) },
    });
    expect(range.dropped.price_range).toBe(1);
    const ad = listingsForSite(cards(product('Ad', '/p', '25 000 грн', ' реклама')), {
      domain: 'shop.test',
      parseRules: { constructor: profile('product', { exclude: { selectors: [], text: ['реклама'] } }) },
    });
    expect(ad.dropped.exclude).toBe(1);
  });

  it('leaves SITE_RULES in charge until the profile is active', () => {
    const builtin = `<div class="product"><div class="product__title"><a href="/thinkpad">ThinkPad</a></div><span class="product__price"><b>10 000 грн</b></span></div>`;
    const custom = [1, 2, 3, 4, 5].map((n) => `<article class="card"><a class="title" href="/c${n}">Custom ${n}</a><span class="price">${n}0 000 грн</span></article>`).join('');
    const html = cards(builtin + custom);
    const idle = profile('product');
    idle.active = false;
    const before = listingsForSite(html, { domain: 'click.ua', parseRules: { constructor: idle } });
    expect(before.items.map((item) => item.title)).toContain('ThinkPad');
    expect(before.items.some((item) => item.title.startsWith('Custom'))).toBe(false);
    const after = listingsForSite(html, { domain: 'click.ua', parseRules: { constructor: profile('product') } });
    expect(after.items).toHaveLength(5);
    expect(after.items.every((item) => item.title.startsWith('Custom'))).toBe(true);
  });

  it('assigns a click to a css strategy and the repeated card', () => {
    const html = cards([1, 2, 3].map((n) => product(`Laptop ${n}`, `/p${n}`, `${n}000 грн`)).join(''));
    const assigned = assignConstructorField({
      html,
      field: 'price',
      sample: '1000 грн',
      selector: 'span.price',
      profile: emptyConstructorProfile(),
    });
    expect(assigned.card.selector).toBe('div.card');
    expect(assigned.fields.price.strategies[0]).toMatchObject({ type: 'css', selector: 'span.price' });
    expect(assigned.fields.price.sample).toBe('1000 грн');
  });
});
