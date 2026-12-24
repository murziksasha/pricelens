# ADR-0006: Host on owner's laptop (LAN), rotating backups
Status: Accepted · Date: 2026-10-27
## Decision
Docker stack runs on the owner's laptop; LAN clients connect to it. Automatic backups rotate by age (`backup_auto_days` / `backup_manual_days`) with an ordinary-file floor (`backup_floor`) and a separate safety-file count (`backup_safety_keep`). The old fixed “keep 10 newest” rotation is retired. Restore, download, delete, delete-all, and upload are available from the UI. The audit log uses the same settings screen for `audit_keep_days` and `audit_keep_count` and prunes on write and on page load.
## Alternative considered
Dedicated always-on PC/mini-PC (deferred; migration = restore a backup on the new host).
## Consequences
No service while laptop is off; missed schedules catch up on start.
