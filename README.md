# Ruckus party games

31 party games that run in any browser. Needs Node.js 18 or newer. No packages to install.

## Try it on your computer
1. Open a terminal in this folder and run `node server.js`
2. Open http://localhost:3000
3. Phones on the same Wi-Fi can join at `http://YOUR-COMPUTER-IP:3000`

## Put it online
Upload this folder to any host that runs Node (start command: `node server.js`). Use one server instance, because rooms live in its memory and close if it restarts. The site needs an https address for the microphone game, offline play and payments.

## Turn payments on
Payments use Stripe Checkout. Set these on your host, never in the code:

| Setting | What it is |
|---|---|
| `STRIPE_SECRET_KEY` | From your Stripe dashboard. Start with the `sk_test_` one |
| `PUBLIC_URL` | Your address, such as `https://yourgame.com` |
| `APP_SECRET` | Any long random text. Keeps passes valid if your Stripe key changes |
| `CURRENCY` | Optional, such as `usd`. Default is `nzd` |
| `TRUST_PROXY` | Set to `1` if your host sits behind a proxy |

Prices are at the top of `server.js`. Which payment methods show up is chosen in your Stripe dashboard.

## Before you charge real people
- Test every plan with a Stripe test key.
- Add a privacy policy, terms and a refund policy.
- The pass is remembered in the buyer's browser. There are no accounts, so clearing the browser loses it.
- The game code is visible in the browser, so a determined person could unlock it without paying.
