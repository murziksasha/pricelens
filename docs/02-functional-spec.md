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
- FR-ADM-003 Audit log of admin actions. One log (purchases, users, grouping, sites, settings, backups). Rows older than `audit_keep_days` (default 90, range 1–365; 90 days means three months) are removed, then the oldest rows are removed until the count is at most `audit_keep_count` (default 500, range 1–5000). Fresh rows are not deleted just to sit under the cap. Prune runs after a new audit row is written and when the audit page is loaded. Saving settings does not prune. Clear (confirm required) deletes every row, then writes one `audit.clear` row with who, when, and how many rows were removed. Automatic prune writes nothing. The page lists every retained row, newest first, in a window about ten rows tall, with the row count above the table. The list omits `payload`.
- FR-ADM-004 **Backups** (admin only):
  - Automatic `pg_dump` on schedule (default daily 03:00, configurable) + manual "Backup now".
  - Rotation uses age plus a floor, not a fixed count of newest files. `auto` files older than `backup_auto_days` (default 30, range 1–365) and `manual` files older than `backup_manual_days` (default 90, range 1–365) may be deleted. Age is the timestamp in the file name. Uploads are stored under a new `manual` name with the current timestamp. `backup_floor` (default 3, range 1–30) counts auto and manual together: expired files are deleted oldest first and deletion stops before the ordinary set would fall below the floor. Files still inside their age are never auto-deleted. A name with no parseable time is not auto-deleted. Names protected for the current pass (the file just created, the dump being restored, the new safety dump) are skipped until a later pass. `backup_safety_keep` (default 3, range 1–30) keeps that many newest safety files by count, with no age limit, and they do not count toward the floor. Saving settings does not delete files. Automatic rotation writes no audit row. An out-of-range value among the six numeric settings rejects the whole settings save.
  - Backup list in UI: one scroll window about ten rows tall, newest first, every file loaded. Summary shows file count and total size. Type is auto, manual, or safety.
  - Actions: **Restore** (with confirmation; a safety backup is taken first), **Download**, **Delete**, **Upload** a backup file to restore.
  - Backups stored in a Docker volume mapped to a host folder (configurable).
  - Missed schedule (laptop was off) runs at next startup.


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
- FR-CON-003 Pagination: user clicks "next page" or the wizard detects the page parameter.
- FR-CON-004 Live preview: extracted results table shown immediately; user confirms or corrects.
- FR-CON-005 Optional detail-page mapping (specs table, seller, condition) using the same click method.
- FR-CON-006 **Resilient selectors** (must not break when classes, tags, or ids are renamed). For every field the system stores several strategies and ranks them:
  1. Structured data first: JSON-LD / schema.org Product/Offer, OpenGraph, microdata, site API JSON, and embedded listing JSON (`__PRERENDERED_STATE__`, `__NEXT_DATA__`).
  2. Semantic anchors: visible label text near the value (e.g. "Ціна", "₴"), ARIA roles/attributes, data-* attributes.
  3. Content patterns: regex/value type (price = number + currency, URL = href to item page).
  4. Relative structure: position within the repeated result card (detected as repeating sibling block), not absolute paths.
  5. CSS/XPath as last resort only.
  Extraction uses the first strategy that returns a valid typed value; all are kept as fallbacks.
- FR-CON-007 Self-healing: when extraction fails or values fail validation, the system re-locates the field by stored sample values/text features, proposes an updated mapping, and notifies the admin for one-click approval.
- FR-CON-008 Health checks: hourly scheduled background test query run per site (or on demand by admin via queued health runs); status green/yellow/red; failing sites auto-fall back to Google (ADR-0001).
- FR-CON-009 Site configs are versioned (history, rollback) and exportable/importable as JSON.
- FR-CON-010 Edit existing site in constructor: admin can select any existing site from a dropdown or via direct link from the Sites list, modify name, domain, or search URL (with probe query token replaced by {query}), and save back an updated config version while preserving existing parse rules.

## Product grouping rules (FR-GRP)
- FR-GRP-001 A product group = brand + model + key specs (category-specific; laptops: CPU model, RAM, storage size, GPU). Example: "Dell Latitude 7490 / i7-8650U / 16GB / 512GB".
- FR-GRP-002 Shop items (new, SKU-based) and classified ads (used, individual units) are both attached to the same group and shown side by side.
- FR-GRP-003 Group view shows: new price range (shops), used price range (classifieds), and estimated resale margin.
- FR-GRP-004 Automatic matching (normalised model names + spec extraction + fuzzy similarity); confidence score shown.
- FR-GRP-005 Manual merge / split / move listing to another group; manual decisions override automatic ones and are remembered.





## Site reliability (FR-REL) — required because all 16 sites ship in v1
- FR-REL-001 Each built-in adapter has an automated contract test (fixed query, expects >= 1 result with valid price/title/link); runs daily and in CI.
- FR-REL-002 Site health dashboard: status, last success, success rate 7d, avg response time, last error with screenshot.
- FR-REL-006 Live health run on the dashboard. A run stores the site snapshot taken when it is created: Check now snapshots enabled sites (paused-but-enabled sites stay in; turned-off sites are omitted and get no queue mark); a row Check snapshots `[siteId]` even when that site is turned off and does not turn it on; the hourly run snapshots enabled sites at schedule time. The worker walks that list. Waiting rows keep Healthy / Degraded / Down / Unknown and add a muted "In queue" mark. The active row hides the old status, shows a spinner, "Checking", and elapsed seconds from the server start time, and is highlighted. The bar reads `Checking {done} / {total} · {site} · {seconds}s` with no time-remaining estimate. When a site finishes, its status, latency, 7-day success, and last error update on that row at once. Cancel (only when the snapshot has more than one site and the run is queued or running) finishes the current site, writes its result, then starts no further site; the control reads "Stopping…" until that site returns. A queued run becomes cancelled immediately. Already finished rows stay, then queue marks clear. Check now and every row Check are disabled while a run is queued, running, or stopping. A one-site run has no Cancel; its bar reads `Checking 0 / 1 · {site}`. The same states apply to the hourly run while this page is open (poll 1s while a run is active, 5s while idle). After a run this visit watched reaches a terminal state, a summary line stays until the next run or until leaving the page: `Checked N sites`, `Stopped after done / total`, or a failure line. No toast, no sound. A reload does not resurrect the summary. The checking indicator does not animate under `prefers-reduced-motion`. Healthy / Degraded / Down, the hourly schedule, and search behavior (FR-REL-004) do not change.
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
