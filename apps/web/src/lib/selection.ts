/** Row selection helpers for the results table (FR-UI-006, FR-VIS-007). Order of ids is kept stable. */

export function toggleId(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
}

/** Adds every visible id to the selection (rows selected before and now hidden stay selected). */
export function selectAll(selected: string[], visible: string[]): string[] {
  const set = new Set(selected);
  return [...selected, ...visible.filter((id) => !set.has(id))];
}

export function allSelected(selected: string[], visible: string[]): boolean {
  if (visible.length === 0) return false;
  const set = new Set(selected);
  return visible.every((id) => set.has(id));
}

/** Most positions one purchase accepts (purchaseSchema). */
export const BULK_PURCHASE_MAX = 20;

export type BulkPurchasePlan =
  | { ok: true; currency: string; items: Array<{ listingId: string; qty: number; unitPrice: number }> }
  | { ok: false; error: 'empty' | 'mixed_currency' | 'too_many' };

/**
 * FR-BUY-007: selected rows become ONE purchase with one position per listing, prefilled with the listing price.
 * A purchase has a single currency, so mixed currencies are refused instead of being converted silently.
 */
export function planBulkPurchase(rows: Array<{ listingId: string; price: number; currency: string }>): BulkPurchasePlan {
  if (rows.length === 0) return { ok: false, error: 'empty' };
  if (rows.length > BULK_PURCHASE_MAX) return { ok: false, error: 'too_many' };
  const currencies = new Set(rows.map((row) => row.currency));
  if (currencies.size > 1) return { ok: false, error: 'mixed_currency' };
  return {
    ok: true,
    currency: rows[0]!.currency,
    items: rows.map((row) => ({ listingId: row.listingId, qty: 1, unitPrice: row.price })),
  };
}
