// Ruckus server: rooms for everyone's phones, plus Stripe payments. No packages needed. Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const E = process.env, PORT = E.PORT || 3000, KEY = E.STRIPE_SECRET_KEY || '', CUR = (E.CURRENCY || 'nzd').toLowerCase();
const STRIPE = E.STRIPE_API || 'https://api.stripe.com', SITE = (E.PUBLIC_URL || E.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const SECRET = E.APP_SECRET || crypto.createHash('sha256').update('ruckus' + KEY).digest('hex');
// Prices are in cents. Change them here.
const PLANS = {
  day: { name: 'Ruckus party pass (24 hours)', cents: 99, days: 1 },
  year: { name: 'Ruckus for one year (does not renew)', cents: 199, days: 365 },
  life: { name: 'Ruckus forever', cents: 299 },
};
const money = c => new Intl.NumberFormat('en', { style: 'currency', currency: CUR }).format(c / 100);
const PAY = !!(KEY && SITE);
// The sponsor banner on the home page. It needs a title and an https link, or it is not shown.
const AD = E.AD_TITLE && /^https:\/\/[^\s]+$/.test((E.AD_LINK || '').trim()) ? { title: E.AD_TITLE.trim().slice(0, 60), text: (E.AD_TEXT || '').trim().slice(0, 120), link: E.AD_LINK.trim() } : null;
const rooms = new Map();
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', apk: 'application/vnd.android.package-archive' };
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`).replace(/&#38;/g, '&amp;').replace(/&#60;/g, '&lt;').replace(/&#62;/g, '&gt;');
const FILL = { SITE: esc(SITE), OWNER: esc(E.OWNER_NAME || 'the person who runs this site'), EMAIL: E.CONTACT_EMAIL ? `<a href="mailto:${esc(E.CONTACT_EMAIL)}">${esc(E.CONTACT_EMAIL)}</a>` : 'the contact address, which is being added' };
// Which page this is. An open app compares it with the one it has, and refreshes itself when they differ
const VER = FILL.VER = crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, 'public/index.html'))).digest('base64url').slice(0, 10);
// Everything that can be downloaded, loaded once at start. Nothing outside this list is ever served.
const FILES = {};
const add = (url, file) => { const ext = file.split('.').pop(); let body = fs.readFileSync(path.join(__dirname, file)); if (ext === 'html') body = Buffer.from(body.toString().replace(/__(SITE|OWNER|EMAIL|VER)__/g, (_, k) => FILL[k])); FILES[url] = { type: TYPES[ext], body, tag: '"' + crypto.createHash('sha1').update(body).digest('base64url') + '"' }; };
for (const f of fs.readdirSync(path.join(__dirname, 'public'))) if (TYPES[f.split('.').pop()]) add('/' + f, 'public/' + f);
for (const f of fs.readdirSync(path.join(__dirname, 'public/art'))) if (f.endsWith('.webp')) add('/art/' + f, 'public/art/' + f);
FILES['/'] = FILES['/index.html'];
// Lets the page ask the browser whether the app is already installed on this device
if (SITE) { const f = FILES['/manifest.json'], m = JSON.parse(f.body); m.related_applications = [{ platform: 'webapp', url: SITE + '/manifest.json' }]; f.body = Buffer.from(JSON.stringify(m)); f.tag = f.tag.replace(/"$/, '-s"'); }
for (const n of ['privacy', 'terms', 'refunds', 'advertise']) add('/' + n, `pages/${n}.html`);

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const read = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 20000) { no(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } }); req.on('error', no); });
// simple per-address limit. CLIENT_IP_HEADER names the header your host puts the visitor's address in.
const visitor = req => (E.CLIENT_IP_HEADER && req.headers[E.CLIENT_IP_HEADER.toLowerCase()]) || (E.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
const hits = new Map(); setInterval(() => hits.clear(), 10000).unref();
const flood = (req, kind, max) => { const k = kind + visitor(req); const n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };
// wrong secret codes: ten per visitor, then a wait of up to an hour
const wrong = new Map(); setInterval(() => wrong.clear(), 3600000).unref();
const miss = req => wrong.set(visitor(req), (wrong.get(visitor(req)) || 0) + 1);

const stripe = async (method, p, form) => {
  const r = await fetch(STRIPE + '/v1/' + p, { method, headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: form && new URLSearchParams(form) });
  const j = await r.json(); if (!r.ok) throw Object.assign(new Error('Stripe: ' + (j.error && j.error.message || r.status)), { status: r.status }); return j;
};
const sign = o => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url'); };
const open = t => { const [b, m] = String(t || '').split('.'); if (!b || !m) return null; const w = crypto.createHmac('sha256', SECRET).update(b).digest(), g = Buffer.from(m, 'base64url'); if (g.length !== w.length || !crypto.timingSafeEqual(g, w)) return null; try { return JSON.parse(Buffer.from(b, 'base64url')); } catch (e) { return null; } };

// Secret codes live on the Stripe payment, so a buyer can get their pass back without an account.
const ABC = 'BCDFGHJKLMNPRSTVWXZ', letters = n => Array.from({ length: n }, () => ABC[crypto.randomInt(ABC.length)]).join('');
const newCode = () => [letters(4), letters(4), letters(4)].join('-');
const tidy = c => { const t = typeof c === 'string' && c.length < 60 ? c.toUpperCase().replace(/[\s-]/g, '') : ''; return /^[BCDFGHJKLMNPRSTVWXZ]{12}$/.test(t) ? t.match(/.{4}/g).join('-') : null; };
const pass = (plan, created, code, pi, sub) => { const exp = PLANS[plan].days ? (created + PLANS[plan].days * 86400) * 1000 : 0; return { plan, exp, code, token: sign({ plan, exp, pi: pi || null, sub: sub || null }) }; };

// The owner's own code, set as OWNER_CODE on the host. Changing it ends every pass made with the old one.
const plain = c => typeof c === 'string' ? c.trim().toLowerCase() : '', OWN = plain(E.OWNER_CODE).length >= 6 ? plain(E.OWNER_CODE) : '';
const ownMark = OWN && crypto.createHmac('sha256', SECRET).update('owner:' + OWN).digest('base64url');

// Free codes the owner gives away, one for each plan. Only scrambled copies are kept here, so reading this file does not reveal them.
// To end a code and every pass made with it, delete its line. GIFT_CODES on the host (plan:scrambled,plan:scrambled) replaces this list.
const GIFTS = E.GIFT_CODES ? Object.fromEntries(E.GIFT_CODES.split(',').map(x => x.split(':')).filter(x => Object.hasOwn(PLANS, x[0]) && x[1])) : {
  life: 'BR907NBAZpev948HeVScj56Q26I_JT0BOi74-WWm5Y4',
  year: 'DoMqZKW0QQc8MI5NE9-Ymo0VK3zx4ifOQ4l3y3ewJOU',
  day: 'InocR_f0oRDRw7_q82x_807HfzmCXqx85bZJ3ACsI9g',
};
const GIFT = /^(BEST|YEAR|DAY)[BCDFGHJKLMNPRSTVWXZ]{12}$/, giftFor = async c => {
  const t = typeof c === 'string' && c.length < 60 ? c.toUpperCase().replace(/[\s-]/g, '') : '', m = GIFT.exec(t); if (!m) return null;
  const plan = { BEST: 'life', YEAR: 'year', DAY: 'day' }[m[1]], h = await new Promise((ok, no) => crypto.scrypt(t, 'ruckus-gift', 32, (e, k) => e ? no(e) : ok(k.toString('base64url'))));
  return GIFTS[plan] && same(h, GIFTS[plan]) ? plan : null;
};

// Owner perks. Only a pass made with the owner's code counts, so other players cannot fake the crown.
const isOwner = t => { const o = ownMark && open(t); return !!(o && o.own && same(o.own, ownMark)); };
// The admin code, set as ADMIN_CODE on the host, for people the owner trusts. Only the first five devices can claim it.
// The list of claimed spots is kept on an archived product in Stripe, so restarts do not lose it. A new code starts a new list.
const ADMIN_SPOTS = 5, adminRaw = plain(E[Object.keys(E).find(k => k.replace(/[^a-z]/gi, '').toLowerCase() === 'admincode')]), ADM = adminRaw.length >= 6 && adminRaw !== OWN ? adminRaw : '';
const admMark = ADM && crypto.createHmac('sha256', SECRET).update('admin:' + ADM).digest('base64url');
const isAdmin = t => { const o = admMark && open(t); return !!(o && o.adm && same(o.adm, admMark)); };
let line = Promise.resolve();
const adminList = 'ruckus_admin_' + crypto.createHmac('sha256', SECRET).update('list:' + ADM).digest('hex').slice(0, 16);
const adminTaken = async () => { const list = await stripe('GET', 'products/' + adminList).catch(e => { if (e.status === 404) return null; throw e; }); return list && Object.entries(list.metadata || {}).filter(([k]) => k.startsWith('spot')).map(([, x]) => x); };
const claimSpot = dev => line = line.catch(() => {}).then(async () => {
  const id = adminList, me = crypto.createHash('sha256').update('ruckus' + dev).digest('hex').slice(0, 24), list = await adminTaken(), taken = list || [];
  if (taken.includes(me)) return true; if (taken.length >= ADMIN_SPOTS) return false;
  const spot = { ['metadata[spot' + (taken.length + 1) + ']']: me };
  await stripe('POST', list ? 'products/' + id : 'products', list ? spot : { id, name: 'Ruckus admin code spots (do not delete)', active: 'false', ...spot }); return true;
});
const BADGES = ['👑', '🔥', '💎', '🦄', '🐐', '🚀'], short = (t, n) => typeof t === 'string' ? t.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n) : '';

// Messages from businesses that want an ad. Kept on an archived Stripe product until the owner deletes them, 30 at most
const INBOX = 'ruckus_inbox', asked = new Map(); setInterval(() => asked.clear(), 3600000).unref();
const inbox = async () => { const x = await stripe('GET', 'products/' + INBOX).catch(e => { if (e.status === 404) return null; throw e; }); return x && Object.entries(x.metadata || {}).filter(([k]) => /^m\d+$/.test(k)); };
const queue = f => line = line.catch(() => {}).then(f);
const keepMessage = m => queue(async () => {
  const all = await inbox(); if (all && all.length >= 30) return false;
  let t = JSON.stringify(m); while (t.length > 490) { m.msg = m.msg.slice(0, -10); t = JSON.stringify(m); }
  const f = { ['metadata[m' + Date.now() + ']']: t }; await stripe('POST', all ? 'products/' + INBOX : 'products', all ? f : { id: INBOX, name: 'Ruckus messages (do not delete)', active: 'false', ...f }); return true;
});

const events = (req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' }); res.write(':\n\n'); const t = setInterval(() => res.write(':\n\n'), 20000); req.on('close', () => clearInterval(t)); };
const push = (res, o) => { if (res && !res.writableEnded && res.writableLength < 500000) res.write('data: ' + JSON.stringify(o) + '\n\n'); };
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
setInterval(() => { for (const [c, r] of rooms) if (!r.host && Date.now() - r.seen > 120000) { for (const p of r.pl.values()) { p.write('event: gone\ndata: {}\n\n'); p.end(); } rooms.delete(c); } }, 15000).unref();

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname; res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'strict-origin-when-cross-origin'); res.setHeader('x-frame-options', 'SAMEORIGIN');
    if ((req.method === 'GET' || req.method === 'HEAD') && Object.hasOwn(FILES, p)) {
      const f = FILES[p], h = { 'content-type': f.type, 'cache-control': p.startsWith('/art/') ? 'public, max-age=3600' : 'no-cache', etag: f.tag }; if (p.endsWith('.apk')) h['content-disposition'] = 'attachment; filename="Ruckus.apk"';
      if (req.headers['if-none-match'] === f.tag) { res.writeHead(304, h); return res.end(); }
      res.writeHead(200, { ...h, 'content-length': f.body.length }); return res.end(req.method === 'HEAD' ? undefined : f.body);
    }
    if (p === '/install') { res.writeHead(302, { location: '/?install', 'cache-control': 'no-cache' }); return res.end(); }
    if (p === '/api/ping') return json(res, 200, { ruckus: 1, v: VER, pay: PAY, test: PAY && /^.k_test_/.test(KEY), admin: adminRaw ? (ADM ? 'on' : adminRaw === OWN ? 'same as owner code' : 'too short') : 'not set', ad: AD, prices: Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, money(v.cents)])) });
    if (p === '/api/room' && req.method === 'POST') {
      if (flood(req, 'room', 10) || rooms.size > 5000) return json(res, 429, {});
      const b = await read(req).catch(() => ({})); let code;
      if (b.code) { if (!isOwner(b.token)) return json(res, 403, {}); code = String(b.code).toUpperCase(); if (!/^[A-Z]{4}$/.test(code)) return json(res, 400, {}); if (rooms.has(code)) return json(res, 409, {}); } else do code = letters(4); while (rooms.has(code));
      const key = crypto.randomBytes(18).toString('base64url'); rooms.set(code, { key, host: null, pl: new Map(), seen: Date.now() }); return json(res, 200, { code, key });
    }
    const m = /^\/api\/room\/([A-Z]{4})(\/events|\/send|\/own)?$/.exec(p);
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
      if (m[2] === '/own' && req.method === 'POST' && !isHost) {
        if (flood(req, 'own', 60)) return json(res, 429, {});
        const b = await read(req), boss = isOwner(b.token); if (!boss && !isAdmin(b.token)) return json(res, 403, {});
        const title = short(b.title, 20);
        push(r.host, boss ? { from: pid, own: !title || /^admin$/i.test(title) ? 'Owner' : title, badge: BADGES.includes(b.badge) ? b.badge : BADGES[0], line: short(b.line, 40) } : { from: pid, own: 'Admin' }); return json(res, 200, {});
      }
      if (m[2] === '/send' && req.method === 'POST') {
        if (flood(req, 'send', 6000)) return json(res, 429, {});
        const b = await read(req);
        if (isHost) { if (b.to === '*') for (const q of r.pl.values()) push(q, { d: b.d }); else push(r.pl.get(String(b.to)), { d: b.d }); } else push(r.host, { from: pid, d: b.d });
        return json(res, 200, {});
      }
    }
    if (p === '/api/owner' && req.method === 'POST') {
      if (flood(req, 'own', 60)) return json(res, 429, {});
      const b = await read(req); if (!isOwner(b.token)) return json(res, 403, {});
      const on = [...rooms.values()].filter(r => r.host); const used = ADM && PAY ? await adminTaken().then(x => x ? x.length : 0, () => null) : null;
      return json(res, 200, { rooms: on.length, players: on.reduce((n, r) => n + r.pl.size, 0), ...(used === null ? {} : { admins: used, spots: ADMIN_SPOTS }) });
    }
    if (PAY && p === '/api/hello' && req.method === 'POST') {
      if (flood(req, 'hello', 10)) return json(res, 429, {});
      const b = await read(req), m = { name: short(b.name, 40), site: short(b.site, 80), email: short(b.email, 80), msg: short(b.msg, 250) };
      if (b.adult !== true || !m.name || !m.msg || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(m.email)) return json(res, 400, {});
      const who = visitor(req), n = (asked.get(who) || 0) + 1; if (n > 3) return json(res, 429, {}); asked.set(who, n);
      return json(res, await keepMessage(m) ? 200 : 409, {});
    }
    if (PAY && p === '/api/inbox' && req.method === 'POST') {
      if (flood(req, 'own', 60)) return json(res, 429, {});
      const b = await read(req); if (!isOwner(b.token)) return json(res, 403, {});
      if (/^m\d{1,20}$/.test(b.del)) await queue(() => stripe('POST', 'products/' + INBOX, { ['metadata[' + b.del + ']']: '' }));
      return json(res, 200, { mail: (await inbox() || []).map(([id, t]) => { try { return { id, ...JSON.parse(t) }; } catch (e) { return null; } }).filter(Boolean).sort((a, c) => c.id.slice(1) - a.id.slice(1)) });
    }
    if (PAY && req.method === 'POST' && p.startsWith('/api/')) {
      if (flood(req, 'pay', 30)) return json(res, 429, {});
      const b = await read(req);
      if (p === '/api/buy') {
        const pl = Object.hasOwn(PLANS, b.plan) && PLANS[b.plan]; if (!pl) return json(res, 400, {});
        const code = newCode(), note = `${pl.name}. Secret code: ${code}`;
        const f = { mode: pl.every ? 'subscription' : 'payment', 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': CUR, 'line_items[0][price_data][unit_amount]': pl.cents, 'line_items[0][price_data][product_data][name]': pl.name, 'line_items[0][price_data][product_data][description]': 'Secret code: ' + code, 'metadata[plan]': b.plan, 'metadata[restore]': code, success_url: SITE + '/?paid={CHECKOUT_SESSION_ID}', cancel_url: SITE + '/' };
        if (!pl.every) Object.assign(f, { 'payment_intent_data[description]': note, 'payment_intent_data[metadata][plan]': b.plan, 'payment_intent_data[metadata][restore]': code });
        if (pl.every) f['line_items[0][price_data][recurring][interval]'] = pl.every;
        return json(res, 200, { url: (await stripe('POST', 'checkout/sessions', f)).url });
      }
      if (p === '/api/claim') {
        if (!/^cs_[A-Za-z0-9_]+$/.test(b.id || '')) return json(res, 400, {});
        const s = await stripe('GET', 'checkout/sessions/' + b.id), plan = s.metadata && s.metadata.plan;
        if (s.payment_status !== 'paid' || !Object.hasOwn(PLANS, plan || '')) return json(res, 402, {});
        return json(res, 200, pass(plan, s.created, s.metadata.restore, s.payment_intent, s.subscription));
      }
      if (p === '/api/restore') {
        if (wrong.get(visitor(req)) >= 10) return json(res, 429, {});
        if (OWN && same(plain(b.code), OWN)) return json(res, 200, { plan: 'life', exp: 0, owner: 1, token: sign({ plan: 'life', exp: 0, own: ownMark }) });
        if (ADM && same(plain(b.code), ADM)) {
          if (!/^[a-f0-9]{32}$/.test(b.dev)) return json(res, 400, {});
          const got = await claimSpot(b.dev).catch(e => { console.error('Admin code:', e.message); return null; }); if (!got) return json(res, got === null ? 503 : 409, {});
          return json(res, 200, { plan: 'life', exp: 0, admin: 1, token: sign({ plan: 'life', exp: 0, adm: admMark }) });
        }
        const gift = await giftFor(b.code); if (gift) { const exp = PLANS[gift].days ? Date.now() + PLANS[gift].days * 864e5 : 0; return json(res, 200, { plan: gift, exp, token: sign({ plan: gift, exp, gift: GIFTS[gift].slice(0, 12) }) }); }
        const code = tidy(b.code); if (!code) { miss(req); return json(res, 400, {}); }
        const q = new URLSearchParams({ query: `metadata['restore']:'${code}'`, 'expand[]': 'data.latest_charge' });
        const s = (await stripe('GET', 'payment_intents/search?' + q)).data[0]; if (!s) { miss(req); return json(res, 404, {}); }
        const plan = s.metadata && s.metadata.plan; if (s.status !== 'succeeded' || !Object.hasOwn(PLANS, plan || '') || (s.latest_charge && s.latest_charge.refunded)) return json(res, 402, {});
        const t = pass(plan, s.created, code, s.id); return t.exp && t.exp < Date.now() ? json(res, 410, {}) : json(res, 200, t);
      }
      if (p === '/api/check') {
        const t = open(b.token); if (!t || (t.exp && t.exp < Date.now())) return json(res, 200, { ok: false });
        if (t.own) return json(res, 200, isOwner(b.token) ? { ok: true, owner: 1 } : { ok: false });
        if (t.adm) return json(res, 200, isAdmin(b.token) ? { ok: true, admin: 1 } : { ok: false });
        if (t.gift) return json(res, 200, { ok: !!GIFTS[t.plan] && GIFTS[t.plan].slice(0, 12) === t.gift });
        if (t.pi) { const s = await stripe('GET', 'payment_intents/' + encodeURIComponent(t.pi) + '?expand[]=latest_charge').catch(e => { if (e.status === 404) return null; throw e; }); if (!s) return json(res, 200, { ok: false }); if (s.latest_charge && s.latest_charge.refunded) return json(res, 200, { ok: false }); }
        if (t.sub) { const s = await stripe('GET', 'subscriptions/' + encodeURIComponent(t.sub)); if (!['active', 'trialing', 'past_due'].includes(s.status)) return json(res, 200, { ok: false }); }
        return json(res, 200, { ok: true });
      }
    }
    json(res, 404, {});
  } catch (e) { console.error(e.message); if (!res.headersSent) json(res, 500, {}); else res.end(); }
});
server.listen(PORT, () => {
  console.log(`Ruckus is on http://localhost:${server.address().port}  payments ${PAY ? 'on' : 'off (set STRIPE_SECRET_KEY and PUBLIC_URL)'}`);
  if ((E.AD_TITLE || E.AD_LINK) && !AD) console.warn('The banner is off. It needs AD_TITLE, and AD_LINK starting with https://');
  if (adminRaw && !ADM) console.warn('ADMIN_CODE is ignored. It needs 6 characters or more and must differ from OWNER_CODE.');
  if (E.OWNER_CODE && !OWN) console.warn('OWNER_CODE is ignored because it is shorter than 6 characters.');
  if (PAY && !(E.OWNER_NAME && E.CONTACT_EMAIL)) console.warn('Set OWNER_NAME and CONTACT_EMAIL before you charge real people. The terms, privacy and refund pages need them.');
});
