import { describe, expect, it } from 'vitest';
import { allSelected, BULK_PURCHASE_MAX, planBulkPurchase, selectAll, toggleId } from './selection';

describe('row selection FR-UI-006 / FR-VIS-007', () => {
  it('toggles one id and keeps order', () => {
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  it('selects all visible rows without duplicates and keeps hidden picks', () => {
    expect(selectAll(['x', 'a'], ['a', 'b', 'c'])).toEqual(['x', 'a', 'b', 'c']);
    expect(allSelected(['x', 'a', 'b', 'c'], ['a', 'b', 'c'])).toBe(true);
    expect(allSelected(['a'], ['a', 'b'])).toBe(false);
    expect(allSelected([], [])).toBe(false);
  });
});

describe('bulk purchase plan FR-BUY-007', () => {
  it('turns the selection into one purchase with a position per listing', () => {
    const plan = planBulkPurchase([
      { listingId: 'a', price: 8000, currency: 'UAH' },
      { listingId: 'b', price: 14000, currency: 'UAH' },
    ]);
    expect(plan).toEqual({
      ok: true,
      currency: 'UAH',
      items: [
        { listingId: 'a', qty: 1, unitPrice: 8000 },
        { listingId: 'b', qty: 1, unitPrice: 14000 },
      ],
    });
  });

  it('refuses mixed currencies, too many rows and an empty selection', () => {
    expect(planBulkPurchase([{ listingId: 'a', price: 1, currency: 'UAH' }, { listingId: 'b', price: 1, currency: 'USD' }])).toEqual({ ok: false, error: 'mixed_currency' });
    const many = Array.from({ length: BULK_PURCHASE_MAX + 1 }, (_, i) => ({ listingId: String(i), price: 1, currency: 'UAH' }));
    expect(planBulkPurchase(many)).toEqual({ ok: false, error: 'too_many' });
    expect(planBulkPurchase([])).toEqual({ ok: false, error: 'empty' });
  });
});
