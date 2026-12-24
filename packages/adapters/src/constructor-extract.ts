import * as cheerio from 'cheerio';
import { isIP } from 'node:net';
import {
  constructorProfileBroken,
  constructorProfileFrom,
  type ConstructorFieldRule,
  type ConstructorProfile,
} from '@pricelens/shared';
import {
  conditionFrom,
  extractListings,
  findCards,
  listingsFromPrepared,
  valueByLabel,
  type ListingDraft,
} from './extract';
import { parseMoney, parseMoneyInText } from './money';
import { isNonPublicAddress } from './url-guard';

export interface SiteExtractInput {
  domain: string;
  parseRules?: unknown;
}

export interface ExtractedListings {
  items: ListingDraft[];
  dropped: Record<string, number>;
}

const SELLER_LABELS = ['магазин', 'продавець', 'продавец', 'seller', 'shop', 'store'];
const PLACE_LABELS = ['місто', 'город', 'локація', 'локация', 'location', 'місце', 'место'];
const ASSIGN_FIELDS = ['title', 'price', 'url', 'seller', 'image', 'location', 'condition'] as const;
export type AssignField = (typeof ASSIGN_FIELDS)[number];

function bump(dropped: Record<string, number>, reason: string) {
  dropped[reason] = (dropped[reason] ?? 0) + 1;
}

function baseOf(domain: string): string {
  const host = domain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return `https://${host || 'preview.local'}/`;
}

function absUrl(base: string, href: string | undefined): string {
  if (!href) return '';
  try {
    return new URL(href, base).toString();
  } catch {
    return '';
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

/** FR-CON-014: product and classified links stay on the site domain. */
export function linkOnSite(url: string, domain: string): boolean {
  const host = hostOf(url);
  const want = domain.toLowerCase().replace(/^www\./, '').split('/')[0]?.replace(/\.$/, '') ?? '';
  if (!host || !want) return false;
  return host === want || host.endsWith(`.${want}`);
}

/** Public http(s) shape. DNS stays with the existing fetch guard; extraction does not resolve names. */
export function publicOfferUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false;
  if (!host.includes('.')) return false;
  if (isIP(host) && isNonPublicAddress(host)) return false;
  return true;
}

function dig(node: unknown, path: string): unknown {
  let current = node;
  for (const part of path.split('.').filter(Boolean)) {
    if (!current || typeof current !== 'object') return null;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string') return record.name;
    if (record.price != null) return textOf(record.price);
  }
  return null;
}

function readStructured($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>, path: string): string | null {
  const scripts = card.find('script[type="application/ld+json"]');
  for (const el of scripts.toArray()) {
    try {
      const found = textOf(dig(JSON.parse($(el).text()), path));
      if (found) return found;
    } catch {
      /* ignore broken blocks */
    }
  }
  let scope = card;
  for (const part of path.split('.').filter(Boolean)) {
    const next = scope.find(`[itemprop="${part}"]`).first();
    if (!next.length) return null;
    scope = next;
  }
  const content = scope.attr('content') ?? scope.text();
  const text = content.replace(/\s+/g, ' ').trim();
  return text || null;
}

function fromPrefix(raw: string): boolean {
  // `\b` is ASCII-only, so it never sits between "від" and the amount.
  return /^(від|от)(?=\s|\d|$)/i.test(raw.trim());
}

function isStruck($: cheerio.CheerioAPI, node: cheerio.Cheerio<any>): boolean {
  if (node.is('s, del, strike')) return true;
  if (/line-through/i.test(node.attr('style') || '')) return true;
  const parents = node.parents();
  for (const el of parents.toArray()) {
    const parent = $(el);
    if (parent.is('s, del, strike')) return true;
    if (/line-through/i.test(parent.attr('style') || '')) return true;
  }
  return false;
}

function preferredHref($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>, profile: ConstructorProfile): string {
  const attr = profile.link.attr || 'href';
  if (profile.link.prefer === 'card') {
    return card.attr(attr) || card.find(`[${attr}]`).first().attr(attr) || '';
  }
  if (profile.link.prefer === 'offer') {
    const links = card.find(`a[${attr}]`).toArray();
    const external = links.find((el) => /^https?:/i.test($(el).attr(attr) || ''));
    return (external ? $(external).attr(attr) : $(links[0]).attr(attr)) || '';
  }
  const titled = card
    .find('h1 a, h2 a, h3 a, h4 a, a')
    .filter((_, el) => $(el).text().trim().length > 0)
    .first();
  return titled.attr(attr) || card.find(`a[${attr}]`).first().attr(attr) || '';
}

interface PriceRead {
  amount: number | null;
  currency: string | null;
  raw: string;
  struck: boolean;
  from: boolean;
}

function priceFromRaw(raw: string, struck: boolean, profile: ConstructorProfile): PriceRead {
  const money = parseMoney(raw) ?? parseMoneyInText(raw);
  return {
    amount: money?.amount ?? null,
    currency: money?.currency ?? null,
    raw,
    struck,
    from: fromPrefix(raw),
  };
}

function readStrategy(
  $: cheerio.CheerioAPI,
  card: cheerio.Cheerio<any>,
  rule: ConstructorFieldRule,
  profile: ConstructorProfile,
  base: string,
): { text: string | null; price: PriceRead | null } {
  for (const strategy of rule.strategies) {
    if (strategy.type === 'structured') {
      const text = readStructured($, card, strategy.path);
      if (text) return { text, price: priceFromRaw(text, false, profile) };
    } else if (strategy.type === 'semantic') {
      const text = valueByLabel($, card, strategy.labels);
      if (text) return { text, price: priceFromRaw(text, false, profile) };
    } else if (strategy.type === 'pattern') {
      if (strategy.kind === 'url') {
        const href = preferredHref($, card, profile);
        if (href) return { text: href, price: null };
      } else {
        const clone = card.clone();
        if (profile.price.ignoreStruck) clone.find('s, del, strike, [style*="line-through"]').remove();
        const raw = clone.text().replace(/\s+/g, ' ').trim();
        const money = parseMoneyInText(raw);
        if (money && money.amount > 0) return { text: raw, price: { amount: money.amount, currency: money.currency, raw, struck: false, from: fromPrefix(raw) } };
        if (profile.price.ignoreStruck && parseMoneyInText(card.text())) {
          return { text: null, price: { amount: null, currency: null, raw: card.text(), struck: true, from: false } };
        }
      }
    } else if (strategy.type === 'relative') {
      if (strategy.role === 'url') {
        const href = preferredHref($, card, profile);
        if (href) return { text: href, price: null };
      } else if (strategy.role === 'price') {
        const raw = card.text().replace(/\s+/g, ' ').trim();
        const money = parseMoneyInText(raw);
        if (money) return { text: raw, price: priceFromRaw(raw, false, profile) };
      } else if (strategy.role === 'title') {
        const text = (card.find('h1, h2, h3, h4').first().text() || card.find('a').first().text()).replace(/\s+/g, ' ').trim();
        if (text) return { text, price: null };
      } else if (strategy.role === 'seller') {
        const text = valueByLabel($, card, SELLER_LABELS) || card.find('.seller, .shop').first().text().replace(/\s+/g, ' ').trim();
        if (text) return { text, price: null };
      } else if (strategy.role === 'image') {
        const src = card.find('img').attr('src') || card.find('img').attr('data-src');
        if (src) return { text: src, price: null };
      } else if (strategy.role === 'location') {
        const text = valueByLabel($, card, PLACE_LABELS);
        if (text) return { text, price: null };
      }
    } else if (strategy.type === 'css') {
      let nodes: cheerio.Cheerio<any>;
      try {
        nodes = card.find(strategy.selector);
      } catch {
        continue;
      }
      if (!nodes.length && card.is(strategy.selector)) nodes = card;
      let struckOnly = false;
      for (const el of nodes.toArray()) {
        const node = $(el);
        const raw = (strategy.attr ? node.attr(strategy.attr) : node.text())?.replace(/\s+/g, ' ').trim() ?? '';
        if (!raw) continue;
        if (isStruck($, node) && profile.price.ignoreStruck) {
          struckOnly = true;
          continue;
        }
        return { text: raw, price: priceFromRaw(raw, false, profile) };
      }
      if (struckOnly) return { text: null, price: { amount: null, currency: null, raw: '', struck: true, from: false } };
    }
  }
  return { text: null, price: null };
}

function excluded($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>, profile: ConstructorProfile): boolean {
  const text = card.text().replace(/\s+/g, ' ').toLowerCase();
  for (const phrase of profile.exclude.text) {
    if (phrase.trim() && text.includes(phrase.trim().toLowerCase())) return true;
  }
  for (const selector of profile.exclude.selectors) {
    if (!selector.trim()) continue;
    try {
      if (card.is(selector) || card.parents(selector).length > 0 || card.find(selector).length > 0) return true;
    } catch {
      /* a bad exclude selector does not drop every row */
    }
  }
  return false;
}

function acceptUrl(url: string, profile: ConstructorProfile, domain: string): boolean {
  if (!url) return false;
  if (profile.rowKind === 'offer') return publicOfferUrl(url);
  return linkOnSite(url, domain);
}

function rowFromCard(
  $: cheerio.CheerioAPI,
  card: cheerio.Cheerio<any>,
  profile: ConstructorProfile,
  domain: string,
  base: string,
): { draft: ListingDraft | null; reason: string | null } {
  if (excluded($, card, profile)) return { draft: null, reason: 'exclude' };
  const titleRead = readStrategy($, card, profile.fields.title, profile, base);
  const priceRead = readStrategy($, card, profile.fields.price, profile, base);
  const urlRead = readStrategy($, card, profile.fields.url, profile, base);
  const sellerRead = profile.fields.seller ? readStrategy($, card, profile.fields.seller, profile, base) : { text: null, price: null };
  const imageRead = profile.fields.image ? readStrategy($, card, profile.fields.image, profile, base) : { text: null, price: null };
  const locationRead = profile.fields.location ? readStrategy($, card, profile.fields.location, profile, base) : { text: null, price: null };
  const conditionRead = profile.fields.condition ? readStrategy($, card, profile.fields.condition, profile, base) : { text: null, price: null };
  const price = priceRead.price;
  if (price?.struck && profile.price.ignoreStruck && (price.amount == null || price.amount <= 0)) {
    return { draft: null, reason: 'struck' };
  }
  if (price?.from && profile.price.ignoreFromPrefix && (price.amount == null || fromPrefix(price.raw))) {
    return { draft: null, reason: 'from_prefix' };
  }
  const amount = price?.amount ?? null;
  if (amount == null || amount <= 0) return { draft: null, reason: 'bad_price' };
  if (profile.price.min != null && amount < profile.price.min) return { draft: null, reason: 'price_range' };
  if (profile.price.max != null && amount > profile.price.max) return { draft: null, reason: 'price_range' };
  const title = (titleRead.text || '').replace(/\s+/g, ' ').trim();
  if (!title) return { draft: null, reason: 'no_title' };
  const href = urlRead.text || '';
  const url = /^https?:/i.test(href) ? href : absUrl(base, href);
  if (!acceptUrl(url, profile, domain)) return { draft: null, reason: 'bad_url' };
  const seller = sellerRead.text?.replace(/\s+/g, ' ').trim() || '';
  if (profile.rowKind === 'offer' && !seller) return { draft: null, reason: 'no_seller' };
  const currency = profile.price.currency === 'detect' ? price?.currency ?? null : profile.price.currency;
  const image = imageRead.text ? absUrl(base, imageRead.text) : null;
  return {
    reason: null,
    draft: {
      title,
      price: amount,
      currency,
      url,
      imageUrl: image,
      location: locationRead.text?.trim() || null,
      seller: seller || null,
      description: null,
      externalId: null,
      condition: conditionRead.text ? conditionFrom(conditionRead.text) : conditionFrom(card.text()),
      rawPrice: price?.raw.slice(0, 80) ?? null,
    },
  };
}

function filterPrepared(items: ListingDraft[], profile: ConstructorProfile, domain: string): ExtractedListings {
  const dropped: Record<string, number> = {};
  const out: ListingDraft[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const title = item.title?.trim() ?? '';
    const blob = `${title} ${item.description ?? ''}`.toLowerCase();
    if (profile.exclude.text.some((phrase) => phrase.trim() && blob.includes(phrase.trim().toLowerCase()))) {
      bump(dropped, 'exclude');
      continue;
    }
    const amount = item.price;
    if (amount == null || amount <= 0) {
      bump(dropped, 'bad_price');
      continue;
    }
    if (profile.price.ignoreFromPrefix && item.rawPrice && fromPrefix(item.rawPrice)) {
      bump(dropped, 'from_prefix');
      continue;
    }
    if (profile.price.min != null && amount < profile.price.min) {
      bump(dropped, 'price_range');
      continue;
    }
    if (profile.price.max != null && amount > profile.price.max) {
      bump(dropped, 'price_range');
      continue;
    }
    if (!title) {
      bump(dropped, 'no_title');
      continue;
    }
    if (!acceptUrl(item.url, profile, domain)) {
      bump(dropped, 'bad_url');
      continue;
    }
    if (profile.rowKind === 'offer' && !item.seller?.trim()) {
      bump(dropped, 'no_seller');
      continue;
    }
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    out.push({
      ...item,
      currency: profile.price.currency === 'detect' ? item.currency : profile.price.currency,
      seller: item.seller ?? null,
    });
  }
  return { items: out, dropped };
}

function extractProfile(html: string, profile: ConstructorProfile, domain: string): ExtractedListings {
  const prepared = listingsFromPrepared(html);
  if (prepared) return filterPrepared(prepared, profile, domain);
  const $ = cheerio.load(html);
  let cards: any[] = [];
  if (profile.card.selector) {
    try {
      cards = $(profile.card.selector).toArray();
    } catch {
      throw new Error('profile_invalid');
    }
  }
  if (cards.length === 0) cards = findCards($);
  const base = baseOf(domain);
  const dropped: Record<string, number> = {};
  const items: ListingDraft[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const row = rowFromCard($, $(card), profile, domain, base);
    if (!row.draft) {
      if (row.reason) bump(dropped, row.reason);
      continue;
    }
    if (seen.has(row.draft.url)) continue;
    seen.add(row.draft.url);
    items.push(row.draft);
  }
  return { items, dropped };
}

/**
 * FR-CON-011 / FR-CON-013. Preview passes `forceProfile` so a draft is visible before confirm.
 * Search and health leave it unset: an inactive profile keeps `extractListings`.
 */
export function listingsForSite(
  html: string,
  site: SiteExtractInput,
  options?: { forceProfile?: boolean },
): ExtractedListings {
  if (constructorProfileBroken(site.parseRules)) throw new Error('profile_invalid');
  const profile = constructorProfileFrom(site.parseRules);
  const useProfile = Boolean(profile && (options?.forceProfile || profile.active));
  if (!useProfile || !profile) {
    return { items: extractListings(html, { baseUrl: baseOf(site.domain) }), dropped: {} };
  }
  return extractProfile(html, profile, site.domain);
}

function classToken(el: { attribs?: Record<string, string> } | undefined): string {
  const raw = el?.attribs?.class || '';
  return raw.split(/\s+/).find((token) => /^[A-Za-z_][\w-]*$/.test(token)) || '';
}

function repeatingCard($: cheerio.CheerioAPI, target: cheerio.Cheerio<any>): cheerio.Cheerio<any> {
  let node = target;
  for (let depth = 0; depth < 8; depth += 1) {
    const parent = node.parent();
    const tag = node.get(0)?.tagName?.toLowerCase();
    const parentTag = parent.get(0)?.tagName?.toLowerCase();
    if (!parent.length || !tag || parentTag === 'body' || parentTag === 'html') break;
    if (parent.children(tag).length >= 3) return node;
    node = parent;
  }
  return target.parent().length ? target.parent() : target;
}

function selectorFor($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>): string {
  const el = card.get(0) as { tagName?: string; attribs?: Record<string, string> } | undefined;
  const tag = el?.tagName?.toLowerCase() || 'div';
  const token = classToken(el);
  if (token && $(`${tag}.${token}`).length >= 2) return `${tag}.${token}`;
  return tag;
}

function relativeSelector($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>, target: cheerio.Cheerio<any>): string {
  const el = target.get(0) as { tagName?: string; attribs?: Record<string, string> } | undefined;
  const tag = el?.tagName?.toLowerCase() || 'div';
  const token = classToken(el);
  const simple = token ? `${tag}.${token}` : tag;
  if (card.find(simple).length >= 1 || card.is(simple)) return simple;
  return tag;
}

/** FR-CON-011: one click replaces the field strategy and keeps the repeated card. */
export function assignConstructorField(input: {
  html: string;
  field: AssignField;
  sample: string;
  selector: string;
  profile: ConstructorProfile;
}): { fields: ConstructorProfile['fields']; card: ConstructorProfile['card'] } {
  const $ = cheerio.load(input.html);
  let matches: cheerio.Cheerio<any>;
  try {
    matches = $(input.selector);
  } catch {
    throw new Error('validation_error');
  }
  const sample = input.sample.replace(/\s+/g, ' ').trim();
  let target = matches.filter((_, el) => sample.length > 0 && $(el).text().replace(/\s+/g, ' ').includes(sample)).first();
  if (!target.length) target = matches.first();
  if (!target.length) throw new Error('validation_error');
  let card = repeatingCard($, target);
  if (input.profile.card.selector) {
    try {
      const inside = $(input.profile.card.selector).filter((_, el) => {
        const node = target.get(0) as { parent?: unknown } | undefined;
        let cursor: { parent?: unknown } | undefined = node;
        while (cursor) {
          if (cursor === el) return true;
          cursor = cursor.parent as { parent?: unknown } | undefined;
        }
        return false;
      });
      if (inside.length) card = inside.first();
    } catch {
      /* keep the repeating ancestor */
    }
  }
  const attr = input.field === 'url' ? input.profile.link.attr || 'href' : input.field === 'image' ? 'src' : undefined;
  const strategy = attr
    ? { type: 'css' as const, selector: relativeSelector($, card, target), attr }
    : { type: 'css' as const, selector: relativeSelector($, card, target) };
  const fields = {
    ...input.profile.fields,
    [input.field]: { strategies: [strategy], sample: sample.slice(0, 200) },
  };
  return {
    fields,
    card: {
      selector: selectorFor($, card),
      sampleText: card.text().replace(/\s+/g, ' ').trim().slice(0, 200),
    },
  };
}
