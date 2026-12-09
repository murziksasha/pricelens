import { describe, expect, it } from 'vitest';
import { bulkMarkSchema, bulkVisitSchema, folderLinksSchema, folderSchema, folderUnlinkSchema } from './schemas';

const id = '11111111-1111-4111-8111-111111111111';

describe('bulk marks FR-VIS-007', () => {
  it('accepts shared marks for many listings but not Bought (FR-BUY-007 goes through a purchase)', () => {
    expect(bulkMarkSchema.safeParse({ listingIds: [id], status: 'interesting' }).success).toBe(true);
    expect(bulkMarkSchema.safeParse({ listingIds: [id], status: 'bought' }).success).toBe(false);
    expect(bulkMarkSchema.safeParse({ listingIds: [], status: 'rejected' }).success).toBe(false);
    expect(bulkVisitSchema.safeParse({ listingIds: ['nope'] }).success).toBe(false);
    expect(bulkVisitSchema.safeParse({ listingIds: Array(501).fill(id) }).success).toBe(false);
  });
});

describe('saved folders FR-SAVE', () => {
  it('trims folder names and rejects empty or long ones', () => {
    expect(folderSchema.parse({ name: '  Laptops ' }).name).toBe('Laptops');
    expect(folderSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(folderSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
  });

  it('needs at least one listing / link id', () => {
    expect(folderLinksSchema.safeParse({ listingIds: [id] }).success).toBe(true);
    expect(folderLinksSchema.safeParse({ listingIds: [] }).success).toBe(false);
    expect(folderUnlinkSchema.safeParse({ linkIds: [id] }).success).toBe(true);
  });
});
