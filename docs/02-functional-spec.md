# 02 — Functional Specification  (Status: Implemented)

## Sites (FR-SITE)
- FR-SITE-001 CRUD for search sites: name, domain, enabled flag, region tags, priority, icon.
- FR-SITE-002 Per-site search mode. **Primary: the site's own search** (URL template with placeholders `{query}`, `{price_min}`, `{price_max}`, `{city}`, `{page}`, or the site's API if available). **Fallback only: Google `site:` query**, used when a site has no usable own search. See ADR-0001.
- FR-SITE-003 Per-site parsing rules (optional): CSS/JSON selectors for price, title, specs, location, date.
- FR-SITE-004 Site groups / presets (e.g. "Ukraine classifieds", "Odesa region").
- FR-SITE-005 Site health indicator (last success, error rate).

## Search (FR-SRCH)
- FR-SRCH-001 One query runs in parallel across selected sites/groups.
- FR-SRCH-002 Filters: price range, currency, condition (new/used), location/radius, date posted.
- FR-SRCH-003 Saved searches with optional schedule (e.g. daily) and "only new since last run".
- FR-SRCH-004 Search history per user, re-runnable.
- FR-SRCH-005 Results cached; configurable refresh to save API quota.

## Results & comparison (FR-CMP)
- FR-CMP-001 Result list: title, price, site, location, date, thumbnail, link.
- FR-CMP-002 Automatic grouping of the same product across sites (model normalisation + fuzzy match); manual merge/split.
- FR-CMP-003 Side-by-side comparison table of selected items: price, specs, features, seller, condition.
- FR-CMP-004 Price analytics per product: min/avg/max, distribution, price history over time.
- FR-CMP-005 Spec extraction (CPU, RAM, storage, GPU, screen) into structured fields; editable manually.
- FR-CMP-006 **Deal score** = (median used price of the product group - listing price) / median, in %. Median computed over active used listings of the same group in the last 30 days (min 3 samples, else "insufficient data").
  - Thresholds (admin-configurable): >= 20% green "Deal", 10-20% yellow, < 10% neutral.
  - Per-group/user **expected sale price** (manual or default = median) and **minimum margin** (default 1 500 UAH).
  - Expected profit = expected sale price - listing price - configurable costs (delivery, repair estimate); shown as "≈ X UAH".
  - Notifications trigger when deal score >= threshold OR expected profit >= minimum margin.
- FR-CMP-007 Export to CSV/XLSX.

## Visited & duplicates (FR-VIS)
- FR-VIS-001 Opening a link via the app records a visit (user, time). "Via the app" means: clicking the listing title (FR-UI-008), Enter on the current row, the link in the Compare drawer, or a link in a saved folder (FR-SAVE-004). Visits are recorded for plain, Ctrl/Cmd and middle clicks on the title.
- FR-VIS-002 In later searches visited listings are marked (badge, dimmed) and filterable ("hide visited").
- FR-VIS-003 Duplicate detection: same URL, same listing ID, or same product re-posted (title trigram, price within 5%, and a hash of the image URL) — marked as duplicate of the original.
- FR-VIS-004 Manual marks per listing: Interesting, Rejected, Bought, Contacted, with notes and tags.
- FR-VIS-005 Visits and statuses (Interesting/Rejected/Bought/Contacted) are **shared across the team**; badge shows who and when (e.g. "Opened by Ivan, 26.10"). Notes can be private or shared (per note).
- FR-VIS-006 Price-change detection on a known listing (badge "price dropped").
- FR-VIS-007 Bulk actions on selected rows: the results table has a selection checkbox per row plus "Select all" (all rows passing the current filter) and "Clear selection". With one or more rows selected the bulk bar applies **Viewed** (records a visit per listing for the acting user), **Interesting** or **Rejected** (sets the shared mark, FR-VIS-005, on every selected listing) and **Bought** (FR-BUY-007) in one action. A new search clears the selection. The current mark is shown as a badge on the row.

## Notifications (FR-NTF)
- FR-NTF-001 Saved search finds new items → in-app notification; optional Telegram/email.

## Administration (FR-ADM)
- FR-ADM-001 User management (see 05).
- FR-ADM-002 Global settings: search API keys, quotas, default sites, language, currency rates.
- FR-ADM-003 **Audit log** (one log):
  - Records purchases, users, grouping, sites, settings and backups. There is no second log and no payload viewer.
  - A row older than `audit_keep_days` is removed, then the oldest rows are removed until the count is at most `audit_keep_count`. The stricter rule wins. Fresh rows are never deleted only to sit under the cap.
  - Defaults: 90 days and 500 rows. “3 months” is 90 days. Ranges: days 1–365, count 1–5000. Zero and blank are rejected.
  - Saving settings does not prune. Prune runs after a new audit row is written and when the audit page loads. No separate cron. Automatic prune writes no audit row.
  - **Clear history** asks in this order: only log rows are deleted (purchases, users, sites and backup files stay); the lines that disappear include purchases, users, grouping, sites, settings and backups; copies inside existing backup files remain until those files are gone. The API requires `{ confirm: true }`. After a confirmed clear, every row is deleted and one `audit.clear` row records who, when, and how many rows were removed.
  - The page loads every retained row, newest first, shows the row count, and scrolls inside a window about ten rows tall. No pages. The list response omits `payload`. Columns stay time, actor, action, entity.
- FR-ADM-004 **Backups** (admin only):
  - Automatic `pg_dump` on `backup_cron` (default daily 03:00) plus manual "Backup now". A missed schedule runs at the next startup.
  - Rotation is age plus a floor. It replaces the old `backup_keep` count. A leftover `backup_keep` value is ignored.
  - `auto` files older than `backup_auto_days` (default 30, range 1–365) and `manual` files older than `backup_manual_days` (default 90, range 1–365) may be deleted. Age is the timestamp in `pricelens-<stamp>-<kind>.dump`. A name with no parseable time is not auto-deleted.
  - An upload is always stored as a new `manual` name with the current timestamp. Retention starts at upload. The original snapshot date is not kept.
  - `backup_floor` (default 3, range 1–30) counts auto and manual together. Expired files are deleted oldest first, and deletion stops while the ordinary set would fall below the floor. Files still inside their own age are never auto-deleted.
  - Safety dumps are a separate pool. `backup_safety_keep` (default 3, range 1–30) keeps that many newest safety files by count, with no age limit. They do not count toward the floor.
  - The file just created, the dump being restored, and the new safety dump are protected for that rotation pass. The next pass may delete them if they are expired and the floor allows it.
  - Settings knobs are `audit_keep_days`, `audit_keep_count`, `backup_auto_days`, `backup_manual_days`, `backup_floor`, `backup_safety_keep`, plus `backup_cron`. If any of the six numbers is out of range, the whole settings save is rejected (`invalid_settings`) and nothing is written. Saving settings does not delete files. The new numbers apply on the next create, upload, restore, or nightly backup.
  - Automatic rotation writes no audit row. A worker log line lists deleted names. A manual single delete writes `backup.delete`.
  - The list loads every file, newest first, in a window about ten rows tall. Above it: file count and total size. The type label is auto, manual, or safety. No disk quota and no refusal to create a backup because the folder is large.
  - **Restore** asks first and takes a safety dump; that dump and the file being restored stay protected for that rotation. **Download** saves the file. **Delete** always asks, and adds a sentence when the delete would leave fewer ordinary files than the floor or fewer safety files than `backup_safety_keep`; the delete is still allowed. **Delete all backups** removes auto, manual and safety files and does not touch the database. The dialog says the folder will be empty, that automatic protection does not apply, and shows the file count and total size. One `backup.delete_all` row lists the names. The button is disabled when the folder is empty. **Upload** accepts a pg_dump custom-format file, stores it under a new manual name, and restores it.
  - Backups are stored in a Docker volume mapped to a host folder (configurable).


## Initial site catalogue (FR-SITE-010)
Built-in adapters/presets shipped in v1: OLX (olx.ua), Prom.ua, Bigl.ua, Hotline.ua, Rozetka.com.ua, EK.ua, kvshop.com.ua, itbox.ua, click.ua, brain.com.ua, touch.com.ua, skay.ua, pcshop.ua, f.ua, proton-it.kyiv.ua, tex.ua.

## Site selection per search (FR-SITE-011)
- Checkbox list of sites (and groups) shown before each search; select all / none / invert.
- The last selection is saved **per user** and restored next time.

## Search templates (FR-TPL)
- FR-TPL-001 Save a search as a named template: query text, selected sites, filters (price range, condition, city), sort.
- FR-TPL-002 Edit a template: rename, change query, add/remove sites, change filters; duplicate a template.
- FR-TPL-003 Run a template in one click; optional schedule (links to FR-SRCH-003).
- FR-TPL-004 Templates are personal by default; an admin can publish a template as shared.

## Site constructor (FR-CON) — visual, no-code
- FR-CON-001 Admin opens a "New site" wizard: name, domain, search URL (the wizard detects the query parameter by running a test search, e.g. the user searches "test123" on the site and pastes the result URL). The probe word may sit in a query parameter or in the path (OLX uses `/q-<word>/`). Percent-encoding is decoded before the match, and the matched word is stored as `{query}`. Preview fetches the address with the probe word filled in, not the literal `{query}` placeholder.
- FR-CON-002 Built-in browser view of the results page. The web client previews HTML fetched by the server and assigns a clicked value to a field. The worker can also capture a Playwright screenshot plus element boxes for the same URL. Each assignment is stored as a ranked strategy, not a single CSS selector.
- FR-CON-003 Pagination: user clicks "next page" or the wizard detects the page parameter. This iteration does not implement pagination.
- FR-CON-004 Live preview: extracted results table shown immediately; user confirms or corrects.
- FR-CON-005 Optional detail-page mapping (specs table, seller, condition) using the same click method. This iteration does not implement detail-page mapping.
- FR-CON-006 **Resilient selectors** (must not break when classes, tags, or ids are renamed). For every field the system stores several strategies and ranks them:
  1. Structured data first: JSON-LD / schema.org Product/Offer, OpenGraph, microdata, site API JSON, and embedded listing JSON (`__PRERENDERED_STATE__`, `__NEXT_DATA__`).
  2. Semantic anchors: visible label text near the value (e.g. "Ціна", "₴"), ARIA roles/attributes, data-* attributes.
  3. Content patterns: regex/value type (price = number + currency, URL = href to item page).
  4. Relative structure: position within the repeated result card (detected as repeating sibling block), not absolute paths.
  5. CSS/XPath as last resort only.
  Extraction uses the first strategy that returns a valid typed value; all are kept as fallbacks.
- FR-CON-007 Self-healing: when extraction fails or values fail validation, the system re-locates the field by stored sample values/text features, proposes an updated mapping, and notifies the admin for one-click approval. This iteration does not implement self-healing. Existing heal endpoints stay as they are and are not part of the constructor flow.
- FR-CON-008 Health checks: hourly scheduled background test query run per site (or on demand by admin via queued health runs); status green/yellow/red; failing sites auto-fall back to Google (ADR-0001).
- FR-CON-009 Site configs are versioned (history, rollback) and exportable/importable as JSON.
- FR-CON-010 Edit existing site in constructor: admin can select any existing site from a dropdown or via direct link from the Sites list, modify name, domain, or search URL (with probe query token replaced by {query}), and save back an updated config version while preserving existing parse rules.
- FR-CON-011 Constructor profile version 1 is stored at `Site.parseRules.constructor` and validated by the Zod schema in `@pricelens/shared` (the API rejects the same cases, not only the form). `rowKind` is `product`, `offer` or `classified`. An offer requires a seller field. The search template must contain `{query}` (FR-CON-001). Fixed parameters are appended and must not replace the `{query}` parameter. Request headers are limited to `Accept-Language`, `User-Agent` and `Referer` (at most five, each value at most 500 characters). `Cookie`, `Host`, `Authorization` and hop-by-hop headers are rejected. `waitMs` is at most 15 seconds. A wait selector is one CSS selector of at most 200 characters and must not use comma combinators. Admin endpoints, all behind the admin guard, with `{ error: "snake_code" }` bodies: `POST /api/admin/constructor/detect` (also returns fixed parameters that do not contain the probe word), `POST /api/admin/constructor/preview`, `POST /api/admin/constructor/assign`, `POST /api/admin/constructor/save` (creates a site and an inactive profile; an empty `parseRules` object is not a successful save), `PUT /api/admin/constructor/:siteId/profile` (draft, writes a version, does not set `active`), `POST /api/admin/constructor/:siteId/confirm`, `POST /api/admin/constructor/:siteId/rollback`. Audit records that the profile changed and does not store header values. Preview still expands `{query}` before the fetch and refuses internal addresses.
- FR-CON-012 Confirm sets `active` only when the saved profile just produced at least five valid rows (title, price greater than zero, usable link, and a seller on an offer). Otherwise the response is `preview_not_ready`. A draft may be saved with `active: false`. Price bounds, struck prices, a leading "від" / "от", and exclude rules drop the row, not the page. The screen stays on `/admin/constructor`: results URL and probe, fixed parameters, fetch settings, row type, sandboxed preview without scripts, click-to-assign, price and exclude rules, parsed rows, confirm, search participation, and rollback. New copy uses `constructor.*` keys in ru, uk and en.
- FR-CON-013 `listingsForSite` is the single reader for preview, search and health. While the profile is inactive, extraction order is unchanged (domain rules, prepared JSON, anchors, cards). An active profile reads prepared `pricelensListings` first, otherwise the profile strategies on each card, and does not call `SITE_RULES` or the generic extractor for that site. `fetch.engine: browser` uses the same Playwright path as `useBrowser`, including the block-page check. `waitForSelector` and `waitMs` apply only to that browser wait. On confirm, `search.enabled`, `pollIntervalMinutes` and `defaultCondition` are copied onto the `Site` columns search already uses. The `poll_interval_minutes` cache floor (FR-SCH-004) is unchanged. Rollback restores the previous `SiteConfigVersion` (`parseRules` and the search columns). If that version has no profile, `active` becomes false and the built-in adapter or generic extractor runs again. Rollback does not delete `SITE_RULES`. A broken active profile fails that site's run only (FR-REL-004). `ListingDraft.seller` is written to `Listing.seller`. If `Listing.url` already belongs to another `siteId`, the row is left unchanged and the site run stays complete with `offer_url_taken`. The profile currency is converted with the existing `priceUah` path.
- FR-CON-014 A product or classified row keeps its link on the site domain after normalisation. An offer row is one shop offer: seller, price and a link that may leave the site, as long as it is a public `http(s)` URL under the existing SSRF check. These ten shops are constructor profiles, not built-in adapters, and are not added to the FR-SITE-010 catalogue: Price.ua (`offer`), Comfy, Foxtrot, Allo, MOYO, Цитрус, Jabko, Stylus, Telemart, Repka (`product`). A captcha or empty shell is replaced from `can.ua`, `sokol.ua`, `mta.ua`, `elmir.ua`, `notebox.com.ua`. Captcha bypass is out of scope.

## Product grouping rules (FR-GRP)
- FR-GRP-001 A product group = brand + model + key specs (category-specific; laptops: CPU model, RAM, storage size, GPU). Example: "Dell Latitude 7490 / i7-8650U / 16GB / 512GB".
- FR-GRP-002 Shop items (new, SKU-based) and classified ads (used, individual units) are both attached to the same group and shown side by side.
- FR-GRP-003 Group view shows: new price range (shops), used price range (classifieds), and estimated resale margin.
- FR-GRP-004 Automatic matching (normalised model names + spec extraction + fuzzy similarity); confidence score shown.
- FR-GRP-005 Manual merge / split / move listing to another group; manual decisions override automatic ones and are remembered.





## Site reliability (FR-REL) — required because all 16 sites ship in v1
- FR-REL-001 Each built-in adapter has an automated contract test (fixed query, expects >= 1 result with valid price/title/link); runs daily and in CI.
- FR-REL-002 Site health dashboard: status, last success, success rate 7d, avg response time, last error with screenshot.
- FR-REL-006 Live health run on the dashboard. A run stores the site snapshot taken when it is created: Check now snapshots enabled sites (paused-but-enabled sites stay in; turned-off sites are omitted and get no queue mark); a row Check snapshots `[siteId]` even when that site is turned off and does not turn it on; the hourly run snapshots enabled sites at schedule time. The worker walks that list. Waiting rows keep Healthy / Degraded / Down / Unknown and add a muted "In queue" mark. The active row hides the old status, shows a spinner, "Checking", and elapsed seconds from the server start time, and is highlighted. The bar reads `Checking {done} / {total} · {site} · {seconds}s` with no time-remaining estimate. When a site finishes, its status, latency, 7-day success, and last error update on that row at once. Cancel (only when the snapshot has more than one site and the run is queued or running) finishes the current site, writes its result, then starts no further site; the control reads "Stopping…" until that site returns. A queued run becomes cancelled immediately. Already finished rows stay, then queue marks clear. Check now and every row Check are disabled while a run is queued, running, or stopping. A one-site run has no Cancel; its bar reads `Checking 0 / 1 · {site}`. The same states apply to the hourly run while this page is open (poll 1s while a run is active, 5s while idle). After a run this visit watched reaches a terminal state, a summary line stays until the next run or until leaving the page: `Checked N sites`, `Stopped after done / total`, or a failure line. No toast, no sound. A reload does not resurrect the summary. The checking indicator does not animate under `prefers-reduced-motion`. A site that does not finish within 90 seconds is stored as red with error timeout and the walk continues, and a running or canceling run with no progress for longer than 90 seconds is closed as error health_run_stalled and is not reused by Check now. Healthy / Degraded / Down, the hourly schedule, and search behavior (FR-REL-004) do not change.
- FR-REL-003 Breakage alert to admins via Telegram + in-app within one failed health cycle.
- FR-REL-004 A broken site never blocks a search: results from healthy sites are shown, broken ones listed with reason; automatic Google fallback where possible.
- FR-REL-005 Saved HTML snapshots of each site's results page for offline regression tests of extractors.


## Purchase history (FR-BUY)
- FR-BUY-001 Marking a listing **Bought** opens a quick form: purchase price (prefilled with listing price), date (today), quantity, optional note, optional actual sale price/date later. Stored with snapshot of listing (title, specs, site, URL, photo).
- FR-BUY-002 When a search result belongs to a product group with past purchases, show an inline badge "Bought before: 2x, last 8 200 UAH on 12.10.2026" on the group and on each listing.
- FR-BUY-003 Group detail panel "Purchase history": table of past purchases (date, price, buyer, source site, sale price if entered, realised margin) + mini price chart overlaying past purchase prices on current listing prices.
- FR-BUY-004 Comparison hint: current listing price vs. your average/last purchase price ("-900 UAH cheaper than your last purchase").
- FR-BUY-005 Purchases page: filterable list (period, brand, buyer, site), totals, export CSV/XLSX.
- FR-BUY-006 Purchases are shared across the team and editable by the buyer or an admin; changes audit-logged.
- FR-BUY-007 Bulk **Bought** (FR-VIS-007) opens a simplified form instead of one quick form per listing: one row per selected listing with unit price (prefilled with the listing price) and quantity (1), plus one optional note. It is saved as **one purchase with one position per listing** (purchase date = today), and every listing gets the Bought mark. A purchase has one currency and at most 20 positions, so a selection with mixed currencies or more than 20 rows is refused with a message; split the selection instead. Sale price and date are entered later on the Purchases page as for any purchase.

## Saved listings (FR-SAVE)
- FR-SAVE-001 Each user has their own **folders** of saved listings (like bookmark folders). Folders and their contents are **private to the user** (ADR-0007): other users, admins included, do not see them in the UI or the API. Marks and visits stay shared (FR-VIS-005); saving a listing does not change its mark.
- FR-SAVE-002 Folders can be created, renamed and deleted. Names are trimmed, 1-80 characters, and unique per user ignoring case (`folder_name_taken`). Deleting a folder deletes its saved links only, never listings, marks or purchases.
- FR-SAVE-003 From the results table the user saves one or many selected rows (FR-VIS-007) into an existing folder or a new one created in the same dialog. A listing already in the folder is skipped (counted as "already there"); the same listing may be in several folders.
- FR-SAVE-004 A saved link keeps a **snapshot** taken when it was saved: title, price, currency, site name, URL and photo URL. The Saved page lists a folder's links newest first with photo, title (a link, FR-UI-008, that records a visit when the listing still exists), saved price, current price when it changed, site, current shared mark and date saved.
- FR-SAVE-005 Links can be removed from a folder individually or in bulk (selection checkboxes, select all).
- FR-SAVE-006 If a listing is deleted (e.g. its site is removed) the saved link stays with its snapshot and URL. Deleting a user deletes their folders (like private notes).
- FR-SAVE API (session required, every route scoped to the caller; another user's folder answers `404 not_found`):
  `GET /api/folders` (with link counts) · `POST /api/folders {name}` · `PATCH /api/folders/:id {name}` · `DELETE /api/folders/:id` · `GET /api/folders/:id` (links with snapshots) · `POST /api/folders/:id/links {listingIds[]}` → `{added, skipped}` · `POST /api/folders/:id/links/remove {linkIds[]}` → `{removed}`.
- FR-VIS-007 API: `POST /api/listings/bulk-visit {listingIds[]}` and `POST /api/listings/bulk-mark {listingIds[], status: interesting|rejected|contacted}` → `{updated}` (at most 500 ids; unknown ids are skipped). Bulk Bought uses `POST /api/purchases` with several items (FR-BUY-007).

## User interface (FR-UI)
- FR-UI-001 Languages from v1: **Russian, Ukrainian, English**; switcher in header; choice saved per user; all strings via i18n files (no hard-coded text).
- FR-UI-002 Light and dark theme, saved per user.
- FR-UI-003 Main screen: search bar + template picker on top; left panel with site checkboxes/groups and filters; main area = results table grouped by product model.
  - The table lists every matching row and the page scrolls. Each product group has a header: normalised name, CPU / RAM / storage, and the new and used price ranges in UAH. Listings with no group sit in a final section.
  - `GET /api/searches/:id` includes `query`, `filters` and `siteIds`. Opening `/?rerun=<id>` loads that search. After a template run the UI navigates there.
  - Each site checkbox shows `health` from `GET /api/me/sites`: `green`, `yellow`, `red`, `paused` or `unknown`. An active pause wins over the last probe. Selection rules are unchanged (FR-SITE-011).
- FR-UI-004 Dense, Excel-like table: sortable/filterable columns, column chooser, row badges (visited, duplicate, deal, bought before, price drop), thumbnails on hover.
  - Sort: price ascending (UAH), discount versus the group's minimum new price, days listed (longest first). The discount is shown whenever a new-price range exists, including when the deal score is "insufficient data".
  - Row filters: hide visited, hide rejected, hide duplicates, plus the text filter. A mark or visit updates the row immediately.
- FR-UI-005 Keyboard shortcuts on the current row (highlighted; set by clicking a row or with Up/Down): V viewed (records a visit), I interesting, R reject, B bought (quick form, FR-BUY-001), Enter open the listing (FR-UI-008), Space toggle selection of the current row, Esc clear the selection, / focus search. Shortcuts are ignored while typing in a field, while a drawer form is open, and when Ctrl/Cmd/Alt is held (so browser shortcuts such as Ctrl+R keep working). Clicking a row moves keyboard focus to the table so the shortcuts apply to it immediately. Mouse: see FR-UI-006 and FR-UI-008.
- FR-UI-006 Row selection and Compare drawer: rows are selected with the row checkbox, Space (FR-UI-005), or **Ctrl/Cmd+click anywhere on the row except the title link**; the header checkbox selects or clears all rows passing the filter. The same selection feeds the Compare drawer (side-by-side comparison, FR-CMP-003) and the bulk actions (FR-VIS-007, FR-SAVE-003). Ctrl/Cmd+click on the title is not selection: it is the browser's "open in new tab" (FR-UI-008). The card lists spec fields (brand, model, CPU, RAM, storage, GPU, screen).
- FR-UI-007 Responsive enough for a tablet browser on the LAN.
- FR-UI-008 The listing title is a real link to the listing URL. A plain click opens it in a new browser tab; Ctrl/Cmd+click and middle click keep the browser's own new-tab behaviour; each records a visit (FR-VIS-001). In the Windows app the link opens in the system default browser (desktop command `open_external`; only http/https URLs are accepted). The same rules apply to links in the Compare drawer and in saved folders.
