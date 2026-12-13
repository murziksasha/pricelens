import { HttpException } from '@nestjs/common';

/** FR-ADM-003 / FR-ADM-004 destructive admin actions require `{ confirm: true }`. */
export function requireConfirm(confirm: unknown): void {
  if (confirm !== true) throw new HttpException({ error: 'confirmation_required' }, 400);
}
