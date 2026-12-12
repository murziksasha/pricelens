# ADR-0007: Saved folders are private per user; bulk Bought is one purchase
Status: Accepted · Date: 2026-12-09
## Context
Users asked to save interesting listings into named groups ("folders") and to mark many results at once.
Most PriceLens data is shared on purpose (visits, marks, purchases; see 05-security-and-roles). Folders are a
personal working list (what I am watching, whom to call tomorrow), closer to private notes than to marks.
Listing rows can disappear (site deleted) while a user still wants the saved link.
## Decision
- Folders and saved links belong to one user and are visible only to that user, admins included. The API scopes
  every folder route to the caller and answers `404 not_found` for another user's folder. Folders are deleted with
  the user, like private notes.
- Saving does not touch shared state: marks and visits stay team-wide (FR-VIS-005).
- A saved link stores a snapshot (title, price, currency, site, URL, photo) and keeps working if the listing row is
  deleted (`listing_id` is set to null).
- Bulk Bought creates one purchase with one position per selected listing via the existing purchases API,
  instead of opening N quick forms. Mixed currencies or more than 20 rows are refused rather than converted.
- The title is a real `<a href>`: browsers keep native new-tab behaviour (no popup blocker, Ctrl/middle click work).
  In the Tauri app the click goes to an `open_external` command that hands http(s) URLs to the default browser.
  Ctrl/Cmd+click on the title therefore opens a tab; selection uses the checkbox, Space or Ctrl/Cmd+click elsewhere
  on the row (fixes the FR-UI-005 / FR-UI-006 conflict).
## Alternatives considered
- Shared team folders: easier collaboration, but mixes personal watch lists; can be added later as an opt-in
  `shared` flag per folder without changing existing data.
- Bulk Bought as N separate purchases: matches the single quick form, but loses "bought together" and floods the
  purchases list.
- `window.open` from JavaScript only: can be blocked as a popup and does nothing in the Tauri webview.
## Consequences
Two new tables, nothing to migrate in existing data. An admin cannot audit another user's folders.
Sharing folders is listed in 07-open-questions.
