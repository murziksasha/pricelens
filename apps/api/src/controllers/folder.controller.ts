import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import {
  addToFolder,
  createFolder,
  deleteFolder,
  getFolder,
  listFolders,
  removeFromFolder,
  renameFolder,
} from '@pricelens/pipeline';
import { folderLinksSchema, folderSchema, folderUnlinkSchema } from '@pricelens/shared';
import type { Request } from 'express';
import { PrismaService } from '../prisma.service';
import { parse, userOf } from '../http';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** FR-SAVE: private per-user folders of saved listings (ADR-0007). Every route is scoped to the caller. */
@Controller('folders')
export class FolderController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  list(@Req() req: Request) {
    return listFolders(this.prisma, userOf(req).id);
  }

  @Post()
  create(@Req() req: Request, @Body() body: unknown) {
    return createFolder(this.prisma, userOf(req).id, parse(folderSchema, body).name);
  }

  @Get(':id')
  one(@Req() req: Request, @Param('id') id: string) {
    return getFolder(this.prisma, userOf(req).id, uuid(id));
  }

  @Patch(':id')
  rename(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return renameFolder(this.prisma, userOf(req).id, uuid(id), parse(folderSchema, body).name);
  }

  @Delete(':id')
  remove(@Req() req: Request, @Param('id') id: string) {
    return deleteFolder(this.prisma, userOf(req).id, uuid(id));
  }

  @Post(':id/links')
  addLinks(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return addToFolder(this.prisma, userOf(req).id, uuid(id), parse(folderLinksSchema, body).listingIds);
  }

  @Post(':id/links/remove')
  removeLinks(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return removeFromFolder(this.prisma, userOf(req).id, uuid(id), parse(folderUnlinkSchema, body).linkIds);
  }
}

function uuid(id: string): string {
  // A malformed id cannot be one of the caller's folders.
  if (!UUID.test(id)) throw Object.assign(new Error('not_found'), { code: 'not_found' });
  return id;
}
