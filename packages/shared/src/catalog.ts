export type SiteFilter = 'price_min' | 'price_max' | 'condition' | 'city' | 'page';

export interface CatalogSite {
  key: string;
  name: string;
  domain: string;
  urlTemplate: string;
  regions: string[];
  groups: string[];
  mode: 'native' | 'google_fallback';
  pollIntervalMinutes: number;
  maxConcurrency: number;
  minDelayMs: number;
  useBrowser: boolean;
  supportedFilters: SiteFilter[];
  unsupportedFilters: string[];
  defaultCondition: 'new' | 'used' | 'unknown';
  /**
   * Earlier built-in values of this site's search URL (and domain). A stored site still holding
   * one of them was never customised, so startup sync may move it to the current one.
   */
  legacyTemplates?: string[];
  legacyDomains?: string[];
}

/** FR-SITE-010 built-in catalogue. Native search URLs; Google is not the default (ADR-0001). */
export const SITE_CATALOG: CatalogSite[] = [
  {
    key: 'olx',
    name: 'OLX',
    domain: 'www.olx.ua',
    urlTemplate:
      'https://www.olx.ua/uk/list/q-{query}/?currency=UAH&search%5Bfilter_float_price%3Afrom%5D={price_min}&search%5Bfilter_float_price%3Ato%5D={price_max}&page={page}',
    regions: ['ua'],
    groups: ['Classifieds'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 1200,
    useBrowser: true,
    supportedFilters: ['price_min', 'price_max', 'page'],
    unsupportedFilters: ['condition', 'city'],
    defaultCondition: 'used',
    legacyTemplates: ['https://www.olx.ua/uk/list/q-{query}/', 'https://www.olx.ua/list/q-{query}/'],
  },
  {
    key: 'prom',
    name: 'Prom.ua',
    domain: 'prom.ua',
    urlTemplate: 'https://prom.ua/ua/search?search_term={query}&price_local__gte={price_min}&price_local__lte={price_max}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 20,
    maxConcurrency: 2,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: ['price_min', 'price_max'],
    unsupportedFilters: ['condition', 'city'],
    defaultCondition: 'new',
  },
  {
    key: 'bigl',
    name: 'Bigl.ua',
    domain: 'bigl.ua',
    urlTemplate: 'https://bigl.ua/ua/search?search_term={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 20,
    maxConcurrency: 2,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
  },
  {
    key: 'hotline',
    name: 'Hotline',
    domain: 'hotline.ua',
    urlTemplate: 'https://hotline.ua/ua/sr/?q={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 20,
    maxConcurrency: 2,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
  },
  {
    key: 'rozetka',
    name: 'Rozetka',
    domain: 'rozetka.com.ua',
    urlTemplate: 'https://search.rozetka.com.ua/ua/search/api/v6/?front-type=xl&country=UA&lang=ua&redirected=1&text={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 15,
    maxConcurrency: 2,
    minDelayMs: 700,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://rozetka.com.ua/ua/search/?text={query}&price={price_min}-{price_max}'],
  },
  {
    key: 'ek',
    name: 'EK.ua',
    domain: 'ek.ua',
    urlTemplate: 'https://ek.ua/ek-list.php?search_={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 900,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
  },
  {
    key: 'kvshop',
    name: 'KVShop',
    domain: 'kvshop.com.ua',
    urlTemplate: 'https://kvshop.com.ua/search/?q={query}',
    regions: ['ua', 'odesa'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://kvshop.com.ua/index.php?route=product/search&search={query}'],
  },
  {
    key: 'itbox',
    name: 'itbox',
    domain: 'www.itbox.ua',
    urlTemplate: 'https://www.itbox.ua/ua/search/?Search={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 20,
    maxConcurrency: 2,
    minDelayMs: 700,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://www.itbox.ua/ua/search/?q={query}'],
  },
  {
    key: 'click',
    name: 'Click.ua',
    domain: 'click.ua',
    urlTemplate: 'https://click.ua/shop/search?q={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://click.ua/search/?query={query}'],
  },
  {
    key: 'brain',
    name: 'Brain',
    domain: 'brain.com.ua',
    urlTemplate: 'https://brain.com.ua/ukr/search/?Search={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 20,
    maxConcurrency: 2,
    minDelayMs: 700,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://brain.com.ua/ukr/search/?q={query}'],
  },
  {
    key: 'touch',
    name: 'Touch',
    domain: 'touch.com.ua',
    urlTemplate: 'https://touch.com.ua/ua/search/?q={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://touch.com.ua/search/?search={query}'],
  },
  {
    key: 'skay',
    name: 'Skay',
    domain: 'skay.ua',
    urlTemplate: 'https://skay.ua/module/ambjolisearch/jolisearch?search_query={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://skay.ua/ua/search/?q={query}'],
  },
  {
    key: 'pcshop',
    name: 'PCShop',
    domain: 'pcshop.ua',
    urlTemplate: 'https://pcshop.ua/index.php?route=product/search&search={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    // Cloudflare Turnstile. The worker opens it in stable Chrome, not headless Chromium (FR-REL-004).
    useBrowser: true,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
  },
  {
    key: 'fua',
    name: 'Epicentr (ex F.ua)',
    domain: 'epicentrk.ua',
    urlTemplate: 'https://epicentrk.ua/search/?q={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://f.ua/search/?query={query}'],
    legacyDomains: ['f.ua'],
  },
  {
    key: 'proton',
    name: 'Proton-IT',
    domain: 'proton-it.kyiv.ua',
    urlTemplate: 'https://proton-it.kyiv.ua/catalog/search/?q={query}',
    regions: ['ua', 'kyiv'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://proton-it.kyiv.ua/index.php?route=product/search&search={query}'],
  },
  {
    key: 'tex',
    name: 'Tex.ua',
    domain: 'tex.ua',
    urlTemplate: 'https://tex.ua/t/tovary?search%5Bwith_name_or_sku%5D={query}',
    regions: ['ua'],
    groups: ['Shops'],
    mode: 'native',
    pollIntervalMinutes: 30,
    maxConcurrency: 1,
    minDelayMs: 800,
    useBrowser: false,
    supportedFilters: [],
    unsupportedFilters: ['price_min', 'price_max', 'condition', 'city'],
    defaultCondition: 'new',
    legacyTemplates: ['https://tex.ua/search/?query={query}'],
  },
];

export const DEFAULT_SETTINGS = {
  deal_green_threshold: 0.2,
  deal_yellow_threshold: 0.1,
  min_margin_uah: 1500,
  cost_delivery: 0,
  cost_repair: 0,
  default_language: 'en',
  default_currency: 'UAH',
  fx_mode: 'nbu',
  fx_usd_uah: 0,
  fx_eur_uah: 0,
  fx_spread_pct: 0,
  asking_to_sale_ratio: 1,
  sale_lookback_days: 180,
  min_own_sales: 2,
  own_sales_use_allocated: true,
  audit_keep_days: 90,
  audit_keep_count: 500,
  backup_auto_days: 30,
  backup_manual_days: 90,
  backup_floor: 3,
  backup_safety_keep: 3,
  backup_cron: '0 3 * * *',
  google_api_key: '',
  google_cx: '',
  telegram_bot_token: '',
  smtp_host: '',
  smtp_port: 587,
  smtp_user: '',
  smtp_password: '',
  smtp_from: '',
  email_enabled: false,
  quiet_start: '',
  quiet_end: '',
} as const;

export function buildSearchUrl(
  template: string,
  params: Record<string, string | number | null | undefined>,
): string {
  let url = template;
  for (const [key, value] of Object.entries(params)) {
    const empty = value === undefined || value === null || value === '';
    if (empty) {
      url = url.replace(new RegExp(`[&?][^=&]*=\\{${key}\\}`, 'g'), '');
      url = url.replaceAll(`{${key}}`, '');
    } else {
      url = url.replaceAll(`{${key}}`, encodeURIComponent(String(value)));
    }
  }
  // Placeholders nobody supplied (e.g. {price_min} when the caller passed no price) are dropped too;
  // sending a literal "{price_min}" makes OLX answer with an empty result page.
  url = url.replace(/[&?][^=&?]*=\{\w+\}/g, (match) => (match.startsWith('?') ? '?' : '')).replace(/\{\w+\}/g, '');
  url = url.replace(/[?&]$/, '').replace('?&', '?').replace(/&&+/g, '&');
  return url;
}

/** FR-ADM-003 / FR-ADM-004 integer knobs. A missing or unreadable stored value uses the default. */
export const RETENTION_LIMITS = {
  audit_keep_days: { min: 1, max: 365, fallback: 90 },
  audit_keep_count: { min: 1, max: 5000, fallback: 500 },
  backup_auto_days: { min: 1, max: 365, fallback: 30 },
  backup_manual_days: { min: 1, max: 365, fallback: 90 },
  backup_floor: { min: 1, max: 30, fallback: 3 },
  backup_safety_keep: { min: 1, max: 30, fallback: 3 },
} as const;

export type RetentionKey = keyof typeof RETENTION_LIMITS;

function retentionInteger(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function retentionValue(settings: Record<string, unknown>, key: RetentionKey): number {
  const limit = RETENTION_LIMITS[key];
  return retentionInteger(settings[key], limit.min, limit.max, limit.fallback);
}

/** True when a present knob is blank, not an integer, or outside its range. Absent keys are fine. */
export function retentionSettingsInvalid(body: Record<string, unknown>): boolean {
  for (const key of Object.keys(RETENTION_LIMITS) as RetentionKey[]) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue;
    const limit = RETENTION_LIMITS[key];
    const value = body[key];
    const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < limit.min || parsed > limit.max) return true;
  }
  return false;
}

export function backupPolicy(settings: Record<string, unknown>) {
  return {
    autoDays: retentionValue(settings, 'backup_auto_days'),
    manualDays: retentionValue(settings, 'backup_manual_days'),
    floor: retentionValue(settings, 'backup_floor'),
    safetyKeep: retentionValue(settings, 'backup_safety_keep'),
  };
}

export function auditRetention(settings: Record<string, unknown>) {
  return {
    keepDays: retentionValue(settings, 'audit_keep_days'),
    keepCount: retentionValue(settings, 'audit_keep_count'),
  };
}
