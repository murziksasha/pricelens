import { describe, expect, it } from 'vitest';
import {
  applyStaticParams,
  constructorProfileSchema,
  constructorSaveSchema,
  emptyConstructorProfile,
  staticParamConflicts,
  staticParamsFromUrl,
} from './constructor';

function drafted(sample: string) {
  return { strategies: [{ type: 'css' as const, selector: '.x' }], sample };
}

function productBody(overrides?: { urlTemplate?: string; headers?: Array<{ name: string; value: string }> }) {
  const profile = emptyConstructorProfile('product');
  profile.fields.title = drafted('Acer');
  profile.fields.price = drafted('1000');
  profile.fields.url = drafted('/p');
  if (overrides?.headers) profile.fetch.headers = overrides.headers as typeof profile.fetch.headers;
  return {
    name: 'Shop',
    domain: 'shop.test',
    urlTemplate: overrides?.urlTemplate ?? 'https://shop.test/search?q={query}',
    profile,
  };
}

describe('constructor profile schema FR-CON-011', () => {
  it('accepts an empty product draft and a filled save', () => {
    expect(constructorProfileSchema.safeParse(emptyConstructorProfile()).success).toBe(true);
    expect(constructorSaveSchema.safeParse(productBody()).success).toBe(true);
  });

  it('rejects a forbidden header', () => {
    const parsed = constructorProfileSchema.safeParse({
      ...emptyConstructorProfile(),
      fetch: {
        ...emptyConstructorProfile().fetch,
        headers: [{ name: 'Cookie', value: 'a=b' }],
      },
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.message === 'forbidden_header')).toBe(true);
    }
  });

  it('rejects a template without {query}', () => {
    const parsed = constructorSaveSchema.safeParse(productBody({ urlTemplate: 'https://shop.test/search?q=laptop' }));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.message === 'query_placeholder')).toBe(true);
    }
  });

  it('rejects an offer without a seller field', () => {
    const profile = emptyConstructorProfile('offer');
    delete profile.fields.seller;
    const parsed = constructorProfileSchema.safeParse(profile);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((issue) => issue.message === 'seller_required')).toBe(true);
    }
  });

  it('rejects a static param that would replace {query}', () => {
    const profile = emptyConstructorProfile();
    profile.fetch.staticParams = [{ name: 'q', value: 'fixed' }];
    expect(staticParamConflicts('https://shop.test/search?q={query}', profile.fetch.staticParams)).toBe(true);
    expect(staticParamConflicts('https://shop.test/q-{query}/', profile.fetch.staticParams)).toBe(false);
  });

  it('lists params that do not contain the probe and does not overwrite an existing query', () => {
    expect(staticParamsFromUrl('https://shop.test/search?q=ноутбук&sort=price', 'ноутбук')).toEqual([
      { name: 'sort', value: 'price' },
    ]);
    expect(applyStaticParams('https://shop.test/search?q=laptop', [{ name: 'q', value: 'other' }, { name: 'sort', value: 'price' }])).toBe(
      'https://shop.test/search?q=laptop&sort=price',
    );
  });
});
