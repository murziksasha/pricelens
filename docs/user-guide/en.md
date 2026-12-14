# PriceLens

Sign in with the account an admin created. The server address can stay empty when you open the UI from the server itself. On the Windows app, enter `http://<lan-ip>:3000`.

Search: tick sites (or a group), set price, condition and city, then search. Failed sites are listed and do not block the others. Visited rows are dimmed.

Open a listing: click its title. It opens in a new tab (in the Windows app, in your default browser) and the row is recorded as viewed. Ctrl+click or middle click on the title also opens a new tab. Or click the row and press Enter.

Keys on the highlighted row: V viewed, I interesting, R reject, B bought, Enter open, Space select, Esc clear the selection, `/` focuses search.

Several rows at once: tick the checkboxes on the left (or Ctrl+click a row outside the title, or press Space). The header checkbox and "Select all" pick every row that passes the filter, "Clear selection" drops them. Then press Viewed, Interesting, Rejected or Bought in the bar above the table. Bought for several rows opens one short form: check the prices and quantities and save them as one purchase. Rows in one purchase must have the same currency, and one purchase holds at most 20 rows.

Saved: select rows and press "Save to folder", then pick a folder or type a new name. The Saved page lists your folders; there you create, rename and delete folders, open saved links (the title is a link) and remove links you no longer need. A saved link keeps the title, price, site and photo even if the listing disappears. Folders are only yours: colleagues and admins do not see them.

Templates save a query and can run on a schedule. Purchases record a price and later a sale. Admins manage users, sites, the constructor, health, settings and backups.

Admin → Settings sets how long the audit log is kept (days and a maximum number of rows) and how backups age out: automatic dumps, manual dumps, a minimum number of ordinary files, and how many safety dumps to keep. Saving those numbers does not delete anything. Admin → Audit lists the log in a short scrolling window and can clear it after a warning: only the log is removed, and a later restore can bring those lines back from a backup file. Admin → Backups lists every file in a short scrolling window with the count and total size. Delete asks every time. Delete all empties the folder, including safety copies, and leaves nothing to restore until the next backup.

The header switches English, Russian and Ukrainian, and light, dark or system theme. The choice is stored on your user.

Colleagues can see and export your searches, visits, marks and purchases; private notes stay yours.
