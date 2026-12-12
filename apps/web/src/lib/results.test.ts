import { describe, expect, it } from 'vitest';
import { discountVsNew, groupRows, spanRange, visibleRows, type DeskRow } from './results';

function row(patch: Partial<DeskRow> & Pick<DeskRow, 'listingId'>): DeskRow {
  return {
    title: patch.listingId,
    price: 1000,
    priceUah: 1000,
    siteName: 'OLX',
    location: 'Odesa',
    daysListed: 1,
    newRange: null,
    groupId: null,
    groupName: null,
    specs: null,
    mark: null,
    visited: null,
    duplicateOf: null,
    ...patch,
  };
}

describe('search desk', () => {
  it('measures the discount against the cheapest new price', () => {
    expect(discountVsNew(row({ listingId: 'a', priceUah: 8000, newRange: { min: 10000, max: 12000 } }))).toBeCloseTo(0.2);
    expect(discountVsNew(row({ listingId: 'b', priceUah: null, newRange: { min: 10000, max: 12000 } }))).toBeNull();
  });

  it('hides rejected and duplicate rows and keeps the rest', () => {
    const rows = [
      row({ listingId: 'open' }),
      row({ listingId: 'seen', visited: { login: 'ivan' } }),
      row({ listingId: 'no', mark: 'rejected' }),
      row({ listingId: 'copy', duplicateOf: 'open' }),
    ];
    expect(visibleRows(rows, { hideVisited: true, hideRejected: true, hideDuplicates: true, filter: '' }).map((item) => item.listingId)).toEqual(['open']);
  });

  it('orders groups by the leading row and leaves ungrouped listings last', () => {
    const rows = [
      row({ listingId: 'loose', priceUah: 100, groupId: null }),
      row({ listingId: 'dear', priceUah: 9000, groupId: 'g', groupName: 'Latitude' }),
      row({ listingId: 'cheap', priceUah: 4000, groupId: 'g', groupName: 'Latitude' }),
      row({ listingId: 'other', priceUah: 5000, groupId: 'h', groupName: 'ThinkPad' }),
    ];
    const groups = groupRows(rows, 'price');
    expect(groups.map((group) => group.id)).toEqual(['g', 'h', 'ungrouped']);
    expect(groups[0]!.rows.map((item) => item.listingId)).toEqual(['cheap', 'dear']);
  });

  it('spans the widest new and used ranges in a group', () => {
    expect(spanRange([{ min: 8000, max: 9000 }, { min: 7000, max: 11000 }, null])).toEqual({ min: 7000, max: 11000 });
    expect(spanRange([null, undefined])).toBeNull();
  });

  it('puts the longest-listed row first', () => {
    const groups = groupRows(
      [
        row({ listingId: 'new', daysListed: 2, groupId: 'g', groupName: 'A' }),
        row({ listingId: 'old', daysListed: 40, groupId: 'g', groupName: 'A' }),
      ],
      'days',
    );
    expect(groups[0]!.rows.map((item) => item.listingId)).toEqual(['old', 'new']);
  });
});
