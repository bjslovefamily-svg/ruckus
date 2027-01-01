// Ruckus server: rooms for everyone's phones, plus Stripe payments. No packages needed. Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const E = process.env, PORT = E.PORT || 3000, KEY = E.STRIPE_SECRET_KEY || '', CUR = (E.CURRENCY || 'nzd').toLowerCase();
const STRIPE = E.STRIPE_API || 'https://api.stripe.com', SITE = (E.PUBLIC_URL || '').replace(/\/$/, '');
const SECRET = E.APP_SECRET || crypto.createHash('sha256').update('ruckus' + KEY).digest('hex');
// Prices are in cents. Change them here.
const PLANS = {
  day: { name: 'Ruckus party pass (24 hours)', cents: 99, days: 1 },
  year: { name: 'Ruckus for one year (does not renew)', cents: 199, days: 365 },
  life: { name: 'Ruckus forever', cents: 299 },
};
const money = c => new Intl.NumberFormat('en', { style: 'currency', currency: CUR }).format(c / 100);
const PAY = !!(KEY && SITE);
const rooms = new Map();
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/manifest.json': ['manifest.json', 'application/manifest+json'], '/icon.svg': ['icon.svg', 'image/svg+xml'], '/sw.js': ['sw.js', 'text/javascript'] };

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const read = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 20000) { no(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } }); req.on('error', no); });
// simple per-address limit
const hits = new Map(); setInterval(() => hits.clear(), 10000).unref();
const flood = (req, kind, max) => { const k = kind + (E.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : req.socket.remoteAddress); const n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };

const stripe = async (method, p, form) => {
  const r = await fetch(STRIPE + '/v1/' + p, { method, headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: form && new URLSearchParams(form) });
  const j = await r.json(); if (!r.ok) throw new Error('Stripe: ' + (j.error && j.error.message || r.status)); return j;
};
const sign = o => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url'); };
const open = t => { const [b, m] = String(t || '').split('.'); if (!b || !m) return null; const w = crypto.createHmac('sha256', SECRET).update(b).digest(), g = Buffer.from(m, 'base64url'); if (g.length !== w.length || !crypto.timingSafeEqual(g, w)) return null; try { return JSON.parse(Buffer.from(b, 'base64url')); } catch (e) { return null; } };

const events = (req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' }); res.write(':\n\n'); const t = setInterval(() => res.write(':\n\n'), 20000); req.on('close', () => clearInterval(t)); };
const push = (res, o) => { if (res && !res.writableEnded && res.writableLength < 500000) res.write('data: ' + JSON.stringify(o) + '\n\n'); };
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
setInterval(() => { for (const [c, r] of rooms) if (!r.host && Date.now() - r.seen > 120000) { for (const p of r.pl.values()) { p.write('event: gone\ndata: {}\n\n'); p.end(); } rooms.delete(c); } }, 15000).unref();

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname; res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'GET' && FILES[p]) { const [f, t] = FILES[p]; res.writeHead(200, { 'content-type': t, 'cache-control': 'no-cache' }); return fs.createReadStream(path.join(__dirname, f)).on('error', () => res.end()).pipe(res); }
    if (p === '/api/ping') return json(res, 200, { ruckus: 1, pay: PAY, prices: Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, money(v.cents)])) });
    if (p === '/api/room' && req.method === 'POST') {
      if (flood(req, 'room', 10) || rooms.size > 5000) return json(res, 429, {});
      let code; do code = Array.from({ length: 4 }, () => 'BCDFGHJKLMNPRSTVWXZ'[crypto.randomInt(19)]).join(''); while (rooms.has(code));
      const key = crypto.randomBytes(18).toString('base64url'); rooms.set(code, { key, host: null, pl: new Map(), seen: Date.now() }); return json(res, 200, { code, key });
    }
    const m = /^\/api\/room\/([A-Z]{4})(\/events|\/send)?$/.exec(p);
    if (m) {
      const r = rooms.get(m[1]); if (!r) { if (flood(req, 'miss', 30)) return json(res, 429, {}); return json(res, 404, {}); }
      const isHost = u.searchParams.has('key'), pid = u.searchParams.get('pid') || '';
      if (isHost ? !same(u.searchParams.get('key'), r.key) : m[2] && !/^p[a-z0-9]{4,20}$/.test(pid)) return json(res, 403, {});
      if (!m[2]) return json(res, 200, { ok: 1 });
      if (m[2] === '/events' && req.method === 'GET') {
        if (!isHost && !r.pl.has(pid) && r.pl.size >= 30) return json(res, 429, {});
        events(req, res); if (isHost) { r.host = res; } else { r.pl.get(pid)?.end(); r.pl.set(pid, res); }
        return void req.on('close', () => { if (isHost) { if (r.host === res) { r.host = null; r.seen = Date.now(); } } else if (r.pl.get(pid) === res) r.pl.delete(pid); });
      }
      if (m[2] === '/send' && req.method === 'POST') {
        if (flood(req, 'send', 6000)) return json(res, 429, {});
        const b = await read(req);
        if (isHost) { if (b.to === '*') for (const q of r.pl.values()) push(q, { d: b.d }); else push(r.pl.get(String(b.to)), { d: b.d }); } else push(r.host, { from: pid, d: b.d });
        return json(res, 200, {});
      }
    }
    if (PAY && req.method === 'POST' && p.startsWith('/api/')) {
      if (flood(req, 'pay', 30)) return json(res, 429, {});
      const b = await read(req);
      if (p === '/api/buy') {
        const pl = Object.hasOwn(PLANS, b.plan) && PLANS[b.plan]; if (!pl) return json(res, 400, {});
        const f = { mode: pl.every ? 'subscription' : 'payment', 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': CUR, 'line_items[0][price_data][unit_amount]': pl.cents, 'line_items[0][price_data][product_data][name]': pl.name, 'metadata[plan]': b.plan, success_url: SITE + '/?paid={CHECKOUT_SESSION_ID}', cancel_url: SITE + '/' };
        if (pl.every) f['line_items[0][price_data][recurring][interval]'] = pl.every;
        return json(res, 200, { url: (await stripe('POST', 'checkout/sessions', f)).url });
      }
      if (p === '/api/claim') {
        if (!/^cs_[A-Za-z0-9_]+$/.test(b.id || '')) return json(res, 400, {});
        const s = await stripe('GET', 'checkout/sessions/' + b.id), plan = s.metadata && s.metadata.plan;
        if (s.payment_status !== 'paid' || !Object.hasOwn(PLANS, plan || '')) return json(res, 402, {});
        const exp = PLANS[plan].days ? (s.created + PLANS[plan].days * 86400) * 1000 : 0;
        return json(res, 200, { plan, exp, token: sign({ plan, exp, sub: s.subscription || null }) });
      }
      if (p === '/api/check') {
        const t = open(b.token); if (!t || (t.exp && t.exp < Date.now())) return json(res, 200, { ok: false });
        if (t.sub) { const s = await stripe('GET', 'subscriptions/' + encodeURIComponent(t.sub)); if (!['active', 'trialing', 'past_due'].includes(s.status)) return json(res, 200, { ok: false }); }
        return json(res, 200, { ok: true });
      }
    }
    json(res, 404, {});
  } catch (e) { console.error(e.message); if (!res.headersSent) json(res, 500, {}); else res.end(); }
});
server.listen(PORT, () => console.log(`Ruckus is on http://localhost:${PORT}  payments ${PAY ? 'on' : 'off (set STRIPE_SECRET_KEY and PUBLIC_URL)'}`));
