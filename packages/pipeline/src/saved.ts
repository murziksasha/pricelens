import type { PrismaClient } from '@pricelens/db';

type Db = PrismaClient;

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

function num(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value && 'toNumber' in value) return (value as { toNumber: () => number }).toNumber();
  return Number(value);
}

/** Snapshot stored with a saved link (FR-SAVE-004): enough to show and open it even if the listing row is gone. */
export interface SavedSnapshot {
  title: string;
  price: number | null;
  currency: string;
  site: string;
  url: string;
  imageUrl: string | null;
}

/** FR-VIS-007: records one visit per listing for the acting user; unknown ids are skipped. */
export async function bulkVisit(prisma: Db, userId: string, listingIds: string[]) {
  const ids = [...new Set(listingIds)];
  const known = await prisma.listing.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (known.length === 0) return { updated: 0 };
  await prisma.visit.createMany({ data: known.map((row) => ({ userId, listingId: row.id })) });
  return { updated: known.length };
}

/** FR-VIS-007: sets the same shared mark (FR-VIS-005) on many listings in one transaction. */
export async function bulkMark(
  prisma: Db,
  userId: string,
  listingIds: string[],
  status: 'interesting' | 'rejected' | 'contacted',
) {
  const ids = [...new Set(listingIds)];
  const known = await prisma.listing.findMany({ where: { id: { in: ids } }, select: { id: true } });
  await prisma.$transaction(
    known.map((row) =>
      prisma.listingMark.upsert({
        where: { listingId: row.id },
        create: { listingId: row.id, status, tags: [], updatedBy: userId },
        update: { status, updatedBy: userId },
      }),
    ),
  );
  return { updated: known.length };
}

async function ownFolder(prisma: Db, userId: string, folderId: string) {
  const folder = await prisma.savedFolder.findFirst({ where: { id: folderId, userId } });
  // Another user's folder is reported as missing, so folder ids leak nothing (ADR-0007).
  if (!folder) fail('not_found');
  return folder;
}

async function assertNameFree(prisma: Db, userId: string, name: string, exceptId?: string) {
  const clash = await prisma.savedFolder.findFirst({
    where: { userId, name: { equals: name, mode: 'insensitive' }, NOT: exceptId ? { id: exceptId } : undefined },
    select: { id: true },
  });
  if (clash) fail('folder_name_taken');
}

/** FR-SAVE-001: the acting user's folders with link counts, sorted by name. */
export async function listFolders(prisma: Db, userId: string) {
  const rows = await prisma.savedFolder.findMany({
    where: { userId },
    orderBy: { name: 'asc' },
    include: { _count: { select: { links: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    count: row._count.links,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/** FR-SAVE-002 */
export async function createFolder(prisma: Db, userId: string, name: string) {
  await assertNameFree(prisma, userId, name);
  const row = await prisma.savedFolder.create({ data: { userId, name } });
  return { id: row.id, name: row.name, count: 0, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

/** FR-SAVE-002 */
export async function renameFolder(prisma: Db, userId: string, folderId: string, name: string) {
  await ownFolder(prisma, userId, folderId);
  await assertNameFree(prisma, userId, name, folderId);
  const row = await prisma.savedFolder.update({ where: { id: folderId }, data: { name } });
  return { id: row.id, name: row.name };
}

/** FR-SAVE-002: deleting a folder deletes its saved links, never the listings themselves. */
export async function deleteFolder(prisma: Db, userId: string, folderId: string) {
  await ownFolder(prisma, userId, folderId);
  await prisma.savedFolder.delete({ where: { id: folderId } });
  return { ok: true };
}

/** FR-SAVE-003: saves listings into a folder with a snapshot; already saved URLs are skipped. */
export async function addToFolder(prisma: Db, userId: string, folderId: string, listingIds: string[]) {
  await ownFolder(prisma, userId, folderId);
  const listings = await prisma.listing.findMany({
    where: { id: { in: [...new Set(listingIds)] } },
    include: { site: { select: { name: true } } },
  });
  const result = await prisma.savedLink.createMany({
    data: listings.map((listing) => {
      const snapshot: SavedSnapshot = {
        title: listing.title,
        price: num(listing.price),
        currency: listing.currency,
        site: listing.site.name,
        url: listing.url,
        imageUrl: listing.imageUrl,
      };
      return { folderId, listingId: listing.id, url: listing.url, snapshot: snapshot as object };
    }),
    skipDuplicates: true,
  });
  await prisma.savedFolder.update({ where: { id: folderId }, data: { updatedAt: new Date() } });
  return { added: result.count, skipped: listings.length - result.count };
}

/** FR-SAVE-004: folder contents with snapshots plus the live price and shared mark when the listing still exists. */
export async function getFolder(prisma: Db, userId: string, folderId: string) {
  const folder = await ownFolder(prisma, userId, folderId);
  const links = await prisma.savedLink.findMany({
    where: { folderId },
    orderBy: { addedAt: 'desc' },
    include: { listing: { select: { price: true, currency: true, mark: { select: { status: true } } } } },
  });
  return {
    id: folder.id,
    name: folder.name,
    links: links.map((link) => ({
      id: link.id,
      listingId: link.listingId,
      url: link.url,
      addedAt: link.addedAt.toISOString(),
      snapshot: link.snapshot as unknown as SavedSnapshot,
      currentPrice: link.listing ? num(link.listing.price) : null,
      mark: link.listing?.mark?.status ?? null,
    })),
  };
}

/** FR-SAVE-005: removes saved links from one of the user's folders. */
export async function removeFromFolder(prisma: Db, userId: string, folderId: string, linkIds: string[]) {
  await ownFolder(prisma, userId, folderId);
  const result = await prisma.savedLink.deleteMany({ where: { folderId, id: { in: linkIds } } });
  return { removed: result.count };
}
