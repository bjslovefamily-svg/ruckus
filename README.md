# Ruckus party games

58 party games that run in any browser and install like an app. Needs Node.js 18 or newer. No packages to install.

## Try it on your computer
1. Open a terminal in this folder and run `node server.js`
2. Open http://localhost:3000
3. Phones on the same Wi-Fi can join at `http://YOUR-COMPUTER-IP:3000`

Installing, offline play and the microphone game need an https address, so try those once the site is online.

## Put it online with Render
1. Put this folder in a GitHub repository.
2. In Render, choose **New**, then **Blueprint**, and pick the repository. `render.yaml` fills in the setup.
3. Enter `OWNER_NAME` and `CONTACT_EMAIL`. They appear publicly on the privacy, terms and refund pages.
4. Render gives you an https address. Open it on your phone.

The free plan sleeps when nobody is using the site, so the first visitor after a quiet spell waits while it wakes. Rooms live in the server's memory: updating or restarting the site closes them, and you must run only one instance.

## Turn payments on
Until this is done, the shop says passes are coming soon. Add these in your host's settings, never in the code:

| Setting | What it is |
|---|---|
| `STRIPE_SECRET_KEY` | From your Stripe dashboard. Start with the `sk_test_` one |
| `PUBLIC_URL` | Your own address, such as `https://yourgame.com`. Not needed on a Render address |
| `APP_SECRET` | Long random text that signs passes. Render makes one for you |
| `OWNER_CODE` | Optional. Your own secret code, 6 characters or more, longer is safer. Typed into the Secret code box, it opens every game free. Change it to cut off anyone who found it |
| `ADMIN_CODE` | Optional. A code for people you trust, 6 characters or more. The first 5 devices to enter it get every game and some perks. The claimed spots are kept on an archived Stripe product. Change the code to remove every admin and start again with 5 spots |
| `AD_TITLE` | Optional. Sponsor banner heading, up to 60 characters. Without a sponsor, the banner promotes the pass |
| `AD_TEXT` | Optional. One more line for the banner, up to 120 characters |
| `AD_LINK` | Where the banner goes. Must start with `https://` |
| `CURRENCY` | Optional, such as `usd`. Default is `nzd` |
| `CLIENT_IP_HEADER` | The header your host puts the visitor's address in. Set for Render already |
| `TRUST_PROXY` | On other hosts behind one proxy, set to `1` to use `X-Forwarded-For` |

Prices are at the top of `server.js`. The games that need the pass are in the `PAID` list in `public/index.html`; everything else is free. Payment methods are chosen in your Stripe dashboard.

## Secret codes
Each buyer gets a code such as `BCDF-GHJK-LMNP`, shown in the shop after paying. Entering it on another device brings the pass back. To look one up for someone, open their payment in Stripe: the code is in its description. A full refund in Stripe ends the pass and its code.

The owner code also gives owner perks: a title, a badge the server checks, looks, an entrance, a chosen room code, tricks and sounds on every phone, player controls, live counts and an ad preview. Badges are listed in both `server.js` and `public/index.html`.

There are also three free codes to give away, one for each plan, starting BEST, YEAR and DAY. Time starts when the code is typed in, and a code can be used any number of times. Only scrambled copies are in `server.js` (`GIFTS`). Delete a line there to end that code and its passes.

## Before you charge real people
- Buy every plan with a Stripe test key, then restore one on a second device.
- Read `pages/`. The privacy, terms and refund pages are drafts, not legal advice. The 7 day refund window is a suggestion.
- The game code is visible in the browser, so a determined person could unlock it without paying.

## Check it works
`npm test` runs the server against a pretend Stripe. Nothing is charged.

## Game pictures

The pictures in `public/art` are drawn by `tools/art/build.js` from the scenes in `tools/art/scenes.js`. After adding a game, add a scene with the same id and run `node tools/art/build.js` (needs Playwright with Chromium). The app itself does not need this step.

## Android app file

`public/ruckus.apk` is a small app that shows the website full screen, for phones whose browser cannot install websites (Android Go). The website inside it updates by itself. To change the app, edit `android/`, raise `versionCode` in `android/AndroidManifest.xml` and run `android/build.sh`. Updates must be signed with the same private key, which is never stored in this repository.

## Messages from businesses

The banner has a chat with ready-made replies. It passes on a name, website, email and message, which the owner reads and deletes in the owner panel. Up to 30 are kept on an archived Stripe product called `ruckus_inbox`.
