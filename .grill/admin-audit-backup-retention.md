# Admin audit and backup retention

Date: 2026-12-13

## Intent

The admin audit list and the backup list each show about 10 rows, with the rest available by scrolling inside that window. Retention is automatic, with manual overrides and confirmations. Numbers the admin may change live in Settings.

## Decisions

### Audit (FR-ADM-003)

- One log. It already records purchases, users, grouping, sites, settings and backups. The clear button deletes every row.
- A row is removed when it is older than the configured age, and oldest rows are removed when the count is over the configured cap. The stricter rule wins. Fresh rows are never deleted only to shrink the list below the cap; the cap drops the oldest.
- Defaults: 90 days and 500 rows. “3 months” means 90 days, not a calendar month.
- Settings knobs: `audit_keep_days` 1–365, `audit_keep_count` 1–5000. Zero and blank are rejected. Defaults 90 and 500.
- Saving settings does not prune. Prune runs after a new audit row is written and when the audit page is loaded. No separate cron.
- Clear button on the audit page. Dialog, in this order:
  1. Only log rows are deleted. Purchases, users, sites and backup files stay.
  2. The log lines that disappear include purchases, users, grouping, sites, settings and backups.
  3. Copies inside existing backup files remain until those files are gone.
- After a confirmed clear, all rows are deleted and one new row is written: who cleared, when, and how many rows were removed (`audit.clear`). Automatic prune writes nothing.
- API requires `{ confirm: true }`, same pattern as restore.
- The table stays four columns: time, actor, action, entity. No payload viewer.
- The page loads every retained row, newest first, and shows them in a window about 10 rows tall with its own scrollbar. No pages and no “load 10 more”. Show the row count above the table.
- List response omits `payload` so a 5000-row cap stays light. The four columns do not change.

### Backups (FR-ADM-004)

Replace count rotation (`backup_keep`, keep 10 newest) with age plus a floor.

- Nightly (`auto`) files older than `backup_auto_days` may be deleted. Default 30. Range 1–365.
- Manual files older than `backup_manual_days` may be deleted. Default 90. Range 1–365.
- Age is the timestamp in the file name. Files PriceLens creates already use “now”. Restore-from-file still uploads and immediately restores. The stored copy is always renamed to a new `manual` name with the current timestamp, so retention starts at upload. The original snapshot date is not kept.
- Floor `backup_floor` (default 3, range 1–30) counts auto and manual together. Expired files are deleted oldest first, and deletion stops while the number of ordinary files remaining would fall below the floor. Files still inside their own age are never auto-deleted, even when there are dozens.
- Safety dumps stay a separate pool. `backup_safety_keep` (default 3, range 1–30) keeps that many newest safety files by count, with no age limit. They do not count toward the ordinary floor.
- A file whose name has no parseable time is not auto-deleted.
- Names passed as protect (the file just created, the dump being restored, the new safety dump) are not deleted in that rotation pass. The next pass may delete them if they are expired and the floor allows it.
- These knobs replace the `backup_keep` field on the settings form. `backup_cron` stays. Saving settings does not delete files. The new numbers apply on the next create, upload, restore or nightly backup. If any of the six numeric settings is out of range, the whole settings save is rejected and nothing is written.
- Automatic rotation writes no audit row. A worker log line with deleted names is fine. Manual single delete still writes `backup.delete`.
- Single-file delete always asks. Extra sentence when this delete would leave fewer ordinary files than the floor, or fewer safety files than `backup_safety_keep`. The delete is still allowed.
- New button “delete all backups” removes auto, manual and safety. The database is not touched. The dialog states that the folder will be empty, that automatic protection does not apply, and shows the file count and total size. One audit row lists the names (`backup.delete_all`). The button is disabled when the folder has no backup files. Until the next manual or nightly backup, there is nothing to restore.
- The list is one scroll window about 10 rows tall, newest first, all files loaded. Safety has its own type label (today it is shown as manual). Above the list: file count and total size. No disk quota and no refusal to create a backup because the folder is large.
- The backup being restored and the safety copy taken before restore stay protected for that rotation, as they are now.

## Out of scope

- Payload or diff view on an audit row.
- A second audit log split by domain.
- Disk quota or blocking backup creation.
- Pagination or fetching 10 rows at a time.
- Typed-phrase confirmation.
- Pruning audit or backups at the moment settings are saved.
- Changing which actions are written to the log.

## Risks

- Existing dumps keep their current names, so their age stays the stamp already in the name. Only new uploads get a fresh clock.
- `backup_keep` left in the `settings` table is ignored. The form no longer writes it.
- Delete-all can leave zero files until the next successful backup. The dialog says so.
- A restore brings the old audit log back. The clear dialog says so.
