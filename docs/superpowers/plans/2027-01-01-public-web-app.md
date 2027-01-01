# Public Web App Implementation Plan

**Goal:** make Ruckus safe to publish and installable.
**Architecture:** keep the single Node server and single page; static files go in `public/`, legal text in `pages/`.
**Tech Stack:** Node 18+, no runtime packages, `node:test`.
**Spec:** `docs/superpowers/specs/2027-01-01-public-web-app-design.md`

## Review Focus
- Refunded, unpaid or expired payment: restore must refuse.
- Restore code typed in lower case, with spaces or no dashes: must work.
- Code containing search syntax or quotes: must never reach Stripe.
- Stripe settings briefly missing: a paid pass must not be deleted.
- Forged or shared proxy address headers: limits stay per visitor.

### Task 1: Server
- [x] Tests against a fake Stripe: static files, pages, buy, claim, restore, refusals, rate limits
- [x] `POST /api/restore {code} -> {plan, exp, token, code}`; claim returns `code`
- [x] Serve assets and pages; fill in site address; visitor address header setting

### Task 2: Page
- [x] Self-hosted font and QR; icons; manifest; service worker; preview image
- [x] Coming-soon shop; restore form; code display; install button and iPhone steps; footer links

### Task 3: Ship
- [x] `render.yaml`, `package.json`, README
- [x] Browser run: room with phones, offline, install, buy, restore on a second device
