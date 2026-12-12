/** FR-UI-003 / FR-UI-004: group, sort and filter a search table on the client. */

export type ResultSort = 'price' | 'vsNew' | 'days';

export interface DeskRow {
  listingId: string;
  title: string;
  price: number;
  priceUah: number | null;
  siteName: string;
  location: string | null;
  daysListed: number;
  newRange: { min: number; max: number } | null;
  groupId: string | null;
  groupName: string | null;
  specs: Record<string, string | number | null> | null;
  mark: string | null;
  visited: unknown;
  duplicateOf: string | null;
}

/** Union of per-row ranges. Each row's used range excludes itself, so the header takes the widest span. */
export function spanRange(
  ranges: Array<{ min: number; max: number } | null | undefined>,
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const range of ranges) {
    if (!range) continue;
    min = Math.min(min, range.min);
    max = Math.max(max, range.max);
  }
  return Number.isFinite(min) ? { min, max } : null;
}

/** Share below the cheapest new price in the group. Positive means cheaper than new. */
export function discountVsNew(row: Pick<DeskRow, 'priceUah' | 'newRange'>): number | null {
  if (row.priceUah == null || row.newRange == null || row.newRange.min <= 0) return null;
  return (row.newRange.min - row.priceUah) / row.newRange.min;
}

function priceOf(row: DeskRow): number | null {
  return row.priceUah ?? (Number.isFinite(row.price) ? row.price : null);
}

function nullsLast(a: number | null, b: number | null, direction: 'asc' | 'desc'): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return direction === 'asc' ? a - b : b - a;
}

export function compareRows(sort: ResultSort, a: DeskRow, b: DeskRow): number {
  if (sort === 'price') return nullsLast(priceOf(a), priceOf(b), 'asc');
  if (sort === 'days') return b.daysListed - a.daysListed;
  return nullsLast(discountVsNew(a), discountVsNew(b), 'desc');
}

export function visibleRows<T extends DeskRow>(
  rows: T[],
  opts: { hideVisited: boolean; hideRejected: boolean; hideDuplicates: boolean; filter: string },
): T[] {
  const needle = opts.filter.trim().toLowerCase();
  return rows.filter((row) => {
    if (opts.hideVisited && row.visited) return false;
    if (opts.hideRejected && row.mark === 'rejected') return false;
    if (opts.hideDuplicates && row.duplicateOf) return false;
    if (needle && !`${row.title} ${row.siteName} ${row.location ?? ''}`.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export interface ResultGroup<T extends DeskRow> {
  id: string;
  name: string | null;
  rows: T[];
}

/** Named groups first, ordered by the same key as their leading row. Ungrouped listings stay last. */
export function groupRows<T extends DeskRow>(rows: T[], sort: ResultSort): Array<ResultGroup<T>> {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.groupId ?? '';
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const groups: Array<ResultGroup<T>> = [];
  for (const [key, items] of buckets) {
    const sorted = [...items].sort((a, b) => compareRows(sort, a, b));
    groups.push({ id: key || 'ungrouped', name: sorted[0]?.groupName ?? null, rows: sorted });
  }
  const named = groups.filter((group) => group.id !== 'ungrouped');
  const loose = groups.filter((group) => group.id === 'ungrouped');
  named.sort((a, b) => compareRows(sort, a.rows[0]!, b.rows[0]!));
  return [...named, ...loose];
}
