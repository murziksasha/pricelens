import { PrismaClient } from '@pricelens/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addToFolder,
  bulkMark,
  bulkVisit,
  createFolder,
  deleteFolder,
  getFolder,
  listFolders,
  removeFromFolder,
  renameFolder,
} from '../src';
import { dbUrl, makeListing, makeSite, makeUser, migrate, resetDb, runIntegration } from './helpers';

describe.skipIf(!runIntegration)('bulk marks FR-VIS-007 and saved folders FR-SAVE (integration)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  beforeAll(() => migrate());
  beforeEach(() => resetDb(prisma));
  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
  });

  async function lot() {
    const site = await makeSite(prisma);
    const ann = await makeUser(prisma, 'ann');
    const bob = await makeUser(prisma, 'bob');
    const a = await makeListing(prisma, site.id, { title: 'ThinkPad T480', price: 8000 });
    const b = await makeListing(prisma, site.id, { title: 'MacBook Air M1', price: 14000 });
    await prisma.listing.update({ where: { id: a.id }, data: { imageUrl: 'https://img.test/a.jpg' } });
    return { site, ann, bob, a, b };
  }

  it('records visits and sets one shared mark on many listings, skipping unknown ids', async () => {
    const { ann, a, b } = await lot();
    const ghost = '00000000-0000-4000-8000-000000000000';
    expect(await bulkVisit(prisma, ann.id, [a.id, b.id, a.id, ghost])).toEqual({ updated: 2 });
    expect(await prisma.visit.count({ where: { userId: ann.id } })).toBe(2);
    expect(await bulkMark(prisma, ann.id, [a.id, b.id, ghost], 'interesting')).toEqual({ updated: 2 });
    await bulkMark(prisma, ann.id, [b.id], 'rejected');
    const marks = await prisma.listingMark.findMany({ orderBy: { status: 'asc' } });
    expect(marks.map((m) => [m.listingId, m.status, m.updatedBy])).toEqual([
      [a.id, 'interesting', ann.id],
      [b.id, 'rejected', ann.id],
    ]);
  });

  it('keeps folders private, saves snapshots, skips duplicates and survives listing deletion', async () => {
    const { ann, bob, a, b } = await lot();
    const folder = await createFolder(prisma, ann.id, 'Laptops');
    await expect(createFolder(prisma, ann.id, 'laptops')).rejects.toMatchObject({ code: 'folder_name_taken' });
    // Another user may use the same name: folders are per user (ADR-0007).
    await createFolder(prisma, bob.id, 'Laptops');

    expect(await addToFolder(prisma, ann.id, folder.id, [a.id, b.id])).toEqual({ added: 2, skipped: 0 });
    expect(await addToFolder(prisma, ann.id, folder.id, [a.id])).toEqual({ added: 0, skipped: 1 });

    const view = await getFolder(prisma, ann.id, folder.id);
    const saved = view.links.find((link) => link.listingId === a.id)!;
    expect(saved.snapshot).toMatchObject({ title: 'ThinkPad T480', price: 8000, currency: 'UAH', url: a.url, imageUrl: 'https://img.test/a.jpg' });
    expect(saved.snapshot.site).toMatch(/^Test /);

    await expect(getFolder(prisma, bob.id, folder.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(addToFolder(prisma, bob.id, folder.id, [a.id])).rejects.toMatchObject({ code: 'not_found' });
    await expect(deleteFolder(prisma, bob.id, folder.id)).rejects.toMatchObject({ code: 'not_found' });

    expect((await listFolders(prisma, ann.id)).map((f) => [f.name, f.count])).toEqual([['Laptops', 2]]);
    expect((await listFolders(prisma, bob.id)).map((f) => [f.name, f.count])).toEqual([['Laptops', 0]]);

    await prisma.listing.delete({ where: { id: a.id } });
    const after = await getFolder(prisma, ann.id, folder.id);
    const orphan = after.links.find((link) => link.url === a.url)!;
    expect(orphan.listingId).toBeNull();
    expect(orphan.snapshot.title).toBe('ThinkPad T480');
  });

  it('renames, removes links and deletes folders without touching listings; user delete removes folders', async () => {
    const { ann, a, b } = await lot();
    const one = await createFolder(prisma, ann.id, 'Buy');
    const two = await createFolder(prisma, ann.id, 'Later');
    await expect(renameFolder(prisma, ann.id, two.id, 'buy')).rejects.toMatchObject({ code: 'folder_name_taken' });
    expect(await renameFolder(prisma, ann.id, two.id, 'Maybe')).toMatchObject({ name: 'Maybe' });
    await addToFolder(prisma, ann.id, one.id, [a.id, b.id]);
    const links = (await getFolder(prisma, ann.id, one.id)).links;
    expect(await removeFromFolder(prisma, ann.id, one.id, [links[0]!.id])).toEqual({ removed: 1 });
    await deleteFolder(prisma, ann.id, one.id);
    expect(await prisma.savedLink.count()).toBe(0);
    expect(await prisma.listing.count()).toBe(2);
    await prisma.user.delete({ where: { id: ann.id } });
    expect(await prisma.savedFolder.count()).toBe(0);
  });
});
