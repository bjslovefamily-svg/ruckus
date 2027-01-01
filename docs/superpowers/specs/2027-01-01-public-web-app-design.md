# Ruckus: public website and installable web app

**Why:** anyone can open Ruckus at a public address, install it on a phone, and (once Stripe is connected) buy a pass.

**Goals**
- Games and look stay as they are.
- The page said 31 games; there are 33, so the count is corrected.
- "Install Ruckus" button; written steps on iPhone/iPad; PNG icons.
- No free "Test unlock". Without Stripe the shop says passes are coming soon.
- A buyer can restore a pass on another device. This matters most on iPhone, where an installed app does not share storage with Safari.
- QR code and font served by us, so rooms and offline play need no third party.
- Draft privacy, terms and refund pages; preview image for shared links.
- One-file Render setup.

**Not goals:** app stores, accounts, a database, new games.

**Approaches:** installable web app (picked by the owner: no store fees or review, Stripe keeps working); store apps (paid accounts, review, store payments). Stores can wrap the same site later.

**Restore code:** made by the server at checkout, kept in the Stripe payment's metadata and description, so Stripe is the record and no database is needed. Shown in the shop after paying. Refunded payments do not restore.

**Builder's calls:** no npm packages at runtime; `RENDER_EXTERNAL_URL` is used when `PUBLIC_URL` is unset; owner name and contact email on legal pages come from settings; refund window drafted as 7 days for the owner to confirm.
