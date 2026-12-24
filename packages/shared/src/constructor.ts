import { z } from 'zod';

/** FR-CON-011: headers a constructor profile may send. Cookie, Host, Authorization and hop-by-hop names are rejected. */
export const CONSTRUCTOR_HEADER_NAMES = ['Accept-Language', 'User-Agent', 'Referer'] as const;

const HEADER_CANONICAL: Record<string, (typeof CONSTRUCTOR_HEADER_NAMES)[number]> = {
  'accept-language': 'Accept-Language',
  'user-agent': 'User-Agent',
  referer: 'Referer',
};

const strategySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('structured'), path: z.string().trim().min(1).max(120) }),
  z.object({
    type: z.literal('semantic'),
    labels: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
  }),
  z.object({ type: z.literal('pattern'), kind: z.enum(['price', 'url']) }),
  z.object({
    type: z.literal('relative'),
    role: z.enum(['title', 'price', 'url', 'seller', 'image', 'location']),
  }),
  z.object({
    type: z.literal('css'),
    selector: z.string().trim().min(1).max(300),
    attr: z.string().trim().min(1).max(40).optional(),
  }),
]);

const fieldRuleSchema = z.object({
  strategies: z.array(strategySchema).max(8),
  sample: z.string().max(200),
});

const headerSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    value: z.string().max(500),
  })
  .superRefine((header, ctx) => {
    if (!HEADER_CANONICAL[header.name.toLowerCase()]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'forbidden_header', path: ['name'] });
    }
  })
  .transform((header) => ({
    name: HEADER_CANONICAL[header.name.toLowerCase()] ?? header.name,
    value: header.value,
  }));

const staticParamSchema = z.object({
  name: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._~-]+$/),
  value: z.string().max(500),
});

const waitSelectorSchema = z
  .string()
  .max(200)
  .nullable()
  .refine((value) => value == null || (value.trim().length > 0 && !value.includes(',') && !/[\r\n]/.test(value)), {
    message: 'wait_selector',
  });

/** FR-CON-011 / FR-CON-014. Version 1 profile stored at `Site.parseRules.constructor`. */
export const constructorProfileSchema = z
  .object({
    version: z.literal(1),
    active: z.boolean(),
    rowKind: z.enum(['product', 'offer', 'classified']),
    fetch: z.object({
      engine: z.enum(['http', 'browser']),
      waitForSelector: waitSelectorSchema,
      waitMs: z.number().int().min(0).max(15_000),
      acceptLanguage: z.string().max(200),
      headers: z.array(headerSchema).max(5),
      staticParams: z.array(staticParamSchema).max(20),
    }),
    card: z.object({
      selector: z.string().max(300).nullable(),
      sampleText: z.string().max(200),
    }),
    fields: z.object({
      title: fieldRuleSchema,
      price: fieldRuleSchema,
      url: fieldRuleSchema,
      seller: fieldRuleSchema.optional(),
      image: fieldRuleSchema.optional(),
      location: fieldRuleSchema.optional(),
      condition: fieldRuleSchema.optional(),
    }),
    price: z.object({
      currency: z.enum(['UAH', 'USD', 'EUR', 'detect']),
      ignoreStruck: z.boolean(),
      ignoreFromPrefix: z.boolean(),
      min: z.number().nonnegative().nullable(),
      max: z.number().nonnegative().nullable(),
    }),
    link: z.object({
      prefer: z.enum(['title', 'card', 'offer']),
      attr: z.string().trim().min(1).max(40).default('href'),
    }),
    exclude: z.object({
      selectors: z.array(z.string().max(300)).max(30),
      text: z.array(z.string().max(120)).max(30),
    }),
    search: z.object({
      enabled: z.boolean(),
      pollIntervalMinutes: z.number().int().min(1).max(10_080),
      defaultCondition: z.enum(['new', 'used', 'unknown']),
    }),
  })
  .superRefine((profile, ctx) => {
    if (profile.rowKind === 'offer' && !profile.fields.seller) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'seller_required', path: ['fields', 'seller'] });
    }
    const { min, max } = profile.price;
    if (min != null && max != null && min > max) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'price_range', path: ['price', 'min'] });
    }
  });

export type ConstructorProfile = z.infer<typeof constructorProfileSchema>;
export type ConstructorFieldRule = z.infer<typeof fieldRuleSchema>;
export type RowKind = ConstructorProfile['rowKind'];

export function fieldDrafted(rule: { strategies: unknown[]; sample: string } | undefined): boolean {
  if (!rule) return false;
  return rule.sample.trim().length > 0 || rule.strategies.length > 0;
}

/** A static param must not replace the parameter that carries `{query}`. */
export function staticParamConflicts(template: string, params: Array<{ name: string }>): boolean {
  if (!params.length || !template.includes('{query}')) return false;
  let url: URL;
  try {
    url = new URL(template);
  } catch {
    return false;
  }
  for (const [name, value] of url.searchParams) {
    if (!value.includes('{query}')) continue;
    if (params.some((param) => param.name === name)) return true;
  }
  return false;
}

function draftFieldIssues(profile: ConstructorProfile, ctx: z.RefinementCtx) {
  for (const key of ['title', 'price', 'url'] as const) {
    if (!fieldDrafted(profile.fields[key])) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'field_required', path: ['profile', 'fields', key] });
    }
  }
  if (profile.rowKind === 'offer' && !fieldDrafted(profile.fields.seller)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'seller_required', path: ['profile', 'fields', 'seller'] });
  }
}

/** FR-CON-011 new-site save: row kind, a `{query}` template, and draft title, price and url. */
export const constructorSaveSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    domain: z.string().trim().min(1).max(200),
    urlTemplate: z.string().trim().min(1).max(2000),
    key: z.string().trim().min(1).max(40).optional(),
    profile: constructorProfileSchema,
  })
  .superRefine((body, ctx) => {
    if (!body.urlTemplate.includes('{query}')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'query_placeholder', path: ['urlTemplate'] });
    }
    if (staticParamConflicts(body.urlTemplate, body.profile.fetch.staticParams)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'static_param_conflicts', path: ['profile', 'fetch', 'staticParams'] });
    }
    draftFieldIssues(body.profile, ctx);
  });

/** FR-CON-011 draft update of a site that already exists. `active` is forced off by the API. */
export const constructorDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    domain: z.string().trim().min(1).max(200).optional(),
    urlTemplate: z.string().trim().min(1).max(2000).optional(),
    profile: constructorProfileSchema,
  })
  .superRefine((body, ctx) => {
    if (body.urlTemplate != null && !body.urlTemplate.includes('{query}')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'query_placeholder', path: ['urlTemplate'] });
    }
    if (body.urlTemplate && staticParamConflicts(body.urlTemplate, body.profile.fetch.staticParams)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'static_param_conflicts', path: ['profile', 'fetch', 'staticParams'] });
    }
    draftFieldIssues(body.profile, ctx);
  });

export function emptyFieldRule(): ConstructorFieldRule {
  return { strategies: [], sample: '' };
}

export function emptyConstructorProfile(rowKind: RowKind = 'product'): ConstructorProfile {
  const profile: ConstructorProfile = {
    version: 1,
    active: false,
    rowKind,
    fetch: {
      engine: 'http',
      waitForSelector: null,
      waitMs: 0,
      acceptLanguage: 'uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.7',
      headers: [],
      staticParams: [],
    },
    card: { selector: null, sampleText: '' },
    fields: {
      title: emptyFieldRule(),
      price: emptyFieldRule(),
      url: emptyFieldRule(),
    },
    price: {
      currency: 'UAH',
      ignoreStruck: true,
      ignoreFromPrefix: true,
      min: null,
      max: null,
    },
    link: { prefer: 'title', attr: 'href' },
    exclude: { selectors: [], text: [] },
    search: { enabled: true, pollIntervalMinutes: 30, defaultCondition: 'unknown' },
  };
  if (rowKind === 'offer') profile.fields.seller = emptyFieldRule();
  return profile;
}

/** Read a stored profile. Invalid JSON yields null so search keeps the built-in adapter. */
export function constructorProfileFrom(parseRules: unknown): ConstructorProfile | null {
  if (!parseRules || typeof parseRules !== 'object') return null;
  const raw = (parseRules as Record<string, unknown>).constructor;
  const parsed = constructorProfileSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** True when `parseRules.constructor` claims to be active but does not match the schema. */
export function constructorProfileBroken(parseRules: unknown): boolean {
  if (!parseRules || typeof parseRules !== 'object') return false;
  const raw = (parseRules as Record<string, unknown>).constructor;
  if (!raw || typeof raw !== 'object') return false;
  if ((raw as { active?: unknown }).active !== true) return false;
  return !constructorProfileSchema.safeParse(raw).success;
}

/** Query params that do not carry the probe word (FR-CON-011). */
export function staticParamsFromUrl(pageUrl: string, token: string): Array<{ name: string; value: string }> {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return [];
  }
  const needle = token.trim().toLowerCase();
  const out: Array<{ name: string; value: string }> = [];
  for (const [name, value] of url.searchParams) {
    let decoded = value;
    try {
      decoded = decodeURIComponent(value);
    } catch {
      decoded = value;
    }
    if (needle.length >= 2 && decoded.toLowerCase().includes(needle)) continue;
    out.push({ name, value: decoded });
  }
  return out;
}

/** Append static params. Names already present, including the expanded `{query}` param, stay as they are. */
export function applyStaticParams(pageUrl: string, params: Array<{ name: string; value: string }>): string {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return pageUrl;
  }
  for (const param of params) {
    if (!param.name || url.searchParams.has(param.name)) continue;
    url.searchParams.append(param.name, param.value);
  }
  return url.toString();
}

/** Headers for one fetch. Names outside the allow-list are dropped. */
export function profileRequestHeaders(profile: ConstructorProfile): Record<string, string> {
  const headers: Record<string, string> = {};
  if (profile.fetch.acceptLanguage.trim()) headers['accept-language'] = profile.fetch.acceptLanguage.trim();
  for (const header of profile.fetch.headers) {
    const canonical = HEADER_CANONICAL[header.name.toLowerCase()];
    if (!canonical) continue;
    headers[canonical.toLowerCase()] = header.value;
  }
  return headers;
}
