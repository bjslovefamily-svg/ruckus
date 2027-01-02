// Runs the real server against a pretend Stripe. Run: npm test
const { test, before, after } = require('node:test'), assert = require('node:assert'), http = require('http'), path = require('path');
const { spawn } = require('child_process');
const now = () => Math.floor(Date.now() / 1000);
const kids = [], searches = [], products = {}; let stripeDown = false; let fake, fakeUrl, paid, free, bought;
const PAYMENTS = {
  'BCDF-GHJK-LMNP': { plan: 'life' }, 'BBBB-BBBB-BBBB': { plan: 'life', refunded: true },
  'CCCC-CCCC-CCCC': { plan: 'day', created: now() - 2 * 86400 }, 'DDDD-DDDD-DDDD': { plan: 'life', status: 'requires_payment_method' },
};
const run = env => new Promise((ok, no) => {
  const k = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { PATH: process.env.PATH, PORT: '0', ...env } }); kids.push(k);
  k.stdout.on('data', d => { const m = /http:\/\/localhost:(\d+)/.exec(d); if (m) ok('http://127.0.0.1:' + m[1]); }); k.on('exit', c => no(new Error('server stopped ' + c)));
});
const post = (u, b, headers = {}) => fetch(u, { method: 'POST', headers, body: JSON.stringify(b || {}) });
before(async () => {
  fake = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'); let b = '';
    q.on('data', d => b += d); q.on('end', () => {
      const out = o => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(o)); };
      if (q.method === 'POST' && u.pathname === '/v1/checkout/sessions') { bought = new URLSearchParams(b); return out({ url: 'https://checkout.example/x' }); }
      if (u.pathname === '/v1/checkout/sessions/cs_paid') return out({ payment_status: 'paid', created: now(), payment_intent: 'pi_BCDF-GHJK-LMNP', metadata: { plan: 'year', restore: 'BCDF-GHJK-LMNP' } });
      if (u.pathname === '/v1/checkout/sessions/cs_unpaid') return out({ payment_status: 'unpaid', created: now(), metadata: { plan: 'year' } });
      if (u.pathname === '/v1/payment_intents/search') {
        const qy = u.searchParams.get('query'); searches.push(qy); const code = /:'([^']+)'/.exec(qy)[1], p = PAYMENTS[code];
        return out({ data: p ? [{ id: 'pi_' + code, status: p.status || 'succeeded', created: p.created || now(), metadata: { plan: p.plan, restore: code }, latest_charge: { refunded: !!p.refunded } }] : [] });
      }
      if (u.pathname.startsWith('/v1/products')) {
        if (stripeDown) { s.statusCode = 403; return out({ error: { message: 'not allowed' } }); }
        const f = new URLSearchParams(b), id = u.pathname.split('/')[3] || f.get('id'); if (q.method === 'GET' ? !products[id] : u.pathname.split('/')[3] && !products[id]) { s.statusCode = 404; return out({ error: { message: 'no' } }); }
        if (q.method === 'POST') { products[id] = products[id] || { id, metadata: {} }; for (const [k, x] of f) { const m = /^metadata\[(.+)\]$/.exec(k); if (m && x) products[id].metadata[m[1]] = x; else if (m) delete products[id].metadata[m[1]]; } } return setTimeout(() => out(products[id]), 15);
      }
      const one = /^\/v1\/payment_intents\/pi_(.+)$/.exec(u.pathname); if (one && PAYMENTS[one[1]].gone) { s.statusCode = PAYMENTS[one[1]].gone; return out({ error: { message: 'no' } }); } if (one) return out({ latest_charge: { refunded: !!PAYMENTS[one[1]].refunded } });
      s.statusCode = 404; out({ error: { message: 'no' } });
    });
  }).listen(0); await new Promise(r => fake.on('listening', r)); fakeUrl = 'http://127.0.0.1:' + fake.address().port;
  paid = await run({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, RENDER_EXTERNAL_URL: 'https://ruckus.example', CLIENT_IP_HEADER: 'cf-connecting-ip', OWNER_NAME: 'A <b>', CONTACT_EMAIL: 'hi@example.com' });
  free = await run({});
});
after(() => { kids.forEach(k => { k.removeAllListeners('exit'); k.kill(); }); fake.close(); });
let ip = 0; const from = () => ({ 'cf-connecting-ip': '10.0.0.' + ++ip });

test('serves every file the page needs, and nothing else', async () => {
  for (const [f, t] of [['/', 'text/html'], ['/sw.js', 'text/javascript'], ['/manifest.json', 'application/manifest+json'], ['/qrcode.min.js', 'text/javascript'], ['/figtree.woff2', 'font/woff2'], ['/icon-192.png', 'image/png'], ['/icon-512.png', 'image/png'], ['/icon-maskable.png', 'image/png'], ['/apple-touch-icon.png', 'image/png'], ['/share.png', 'image/png'], ['/privacy', 'text/html'], ['/terms', 'text/html'], ['/refunds', 'text/html'], ['/advertise', 'text/html']]) {
    const r = await fetch(free + f); assert.equal(r.status, 200, f); assert.ok(r.headers.get('content-type').startsWith(t), f); assert.ok((await r.arrayBuffer()).byteLength > 100, f);
  }
  for (const f of ['/server.js', '/package.json', '/..%2fserver.js', '/pages/privacy.html']) assert.equal((await fetch(free + f)).status, 404, f);
});
test('the install link opens the install box, and every app icon exists', async () => {
  const r = await fetch(free + '/install', { redirect: 'manual' }); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/?install');
  const m = await (await fetch(free + '/manifest.json')).json(); for (const i of m.icons) { const b = Buffer.from(await (await fetch(free + '/' + i.src)).arrayBuffer()); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src); }
  const own = (await (await fetch(paid + '/manifest.json')).json()).related_applications; assert.deepEqual(own, [{ platform: 'webapp', url: 'https://ruckus.example/manifest.json' }]);
});
test('the page knows its own version, so an open app can refresh itself', async () => {
  const { v } = await (await fetch(free + '/api/ping')).json(), h = await (await fetch(free + '/')).text(); assert.match(v, /^[\w-]{10}$/); assert.ok(h.includes(`VER='${v}'`));
});
test('the Android app downloads as a signed app file', async () => {
  const r = await fetch(free + '/ruckus.apk'), b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(r.headers.get('content-disposition'), /attachment; filename="Ruckus.apk"/); assert.equal(b.subarray(0, 2).toString(), 'PK'); assert.ok(b.includes('APK Sig Block 42'));
});
test('fills in the site address, owner and contact safely', async () => {
  const h = await (await fetch(paid + '/')).text(); assert.ok(h.includes('content="https://ruckus.example/share.png"')); assert.ok(!h.includes('__SITE__'));
  const p = await (await fetch(paid + '/privacy')).text(); assert.ok(p.includes('A &lt;b&gt;')); assert.ok(p.includes('hi@example.com'));
  for (const f of ['/', '/privacy', '/terms', '/refunds']) assert.ok(!/__[A-Z]+__/.test(await (await fetch(free + f)).text()), f);
});
test('most games are free, and every paid game exists', async () => {
  const h = await (await fetch(free + '/')).text(), paidIds = eval(/const PAID=(\[[^\]]*\])/.exec(h)[1]);
  assert.ok(paidIds.length > 0 && paidIds.length < 58 / 2); for (const id of paidIds) assert.ok(h.includes(`{id:'${id}',`) || h.includes(`'${id}|`), id);
});
test('Forehead has full, tidy decks of famous people', async () => {
  const h = await (await fetch(free + '/')).text(), W = s => s.split('|'), F = new Function('W', /const FAMOUS=\{[^]*?\};/.exec(h)[0] + 'return FAMOUS')(W);
  assert.deepEqual(Object.keys(F), ['Celebrities', 'Sports stars', 'Characters', 'History']);
  const all = Object.values(F).flat(); assert.equal(new Set(all).size, all.length); for (const d of Object.values(F)) assert.ok(d.length >= 75); for (const w of all) assert.ok(w === w.trim() && w.length > 1 && w.length < 26, w);
});
test('every game has a picture, and the truth or dare levels are full', async () => {
  const h = await (await fetch(free + '/')).text(), W = s => s.split('|'), ids = [...h.matchAll(/^\{id:'(\w+)'/gm)].map(m => m[1]), all = [...ids, 'bumper', 'paint', 'hail', 'kick', 'kart', 'coins', 'tag', 'crown', 'beam', 'trail'];
  assert.equal(new Set(all).size, 58); for (const id of all) { const r = await fetch(`${free}/art/${id}.webp`), b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200, id); assert.equal(r.headers.get('content-type'), 'image/webp'); assert.ok(b.length > 4000 && b.length < 90000, id); }
  const H = new Function('W', /const HEAT=\{[^]*?\)\}\};/.exec(h)[0] + 'return HEAT')(W); assert.deepEqual(Object.keys(H), ['Normal', 'Spicy', 'Extreme']);
  for (const l of Object.values(H)) for (const k of ['t', 'd']) { assert.ok(l[k].length >= 18); assert.equal(new Set(l[k]).size, l[k].length); }
});
test('legal pages keep paragraphs out of headings', async () => {
  for (const f of ['/privacy', '/terms', '/refunds']) for (const m of (await (await fetch(free + f)).text()).matchAll(/<h2>([^]*?)<\/h2>/g)) assert.ok(m[1].length < 40, f);
});
test('without Stripe nothing can be bought or restored', async () => {
  assert.equal((await (await fetch(free + '/api/ping')).json()).pay, false);
  for (const a of ['buy', 'claim', 'restore']) assert.equal((await post(`${free}/api/${a}`, { plan: 'life' })).status, 404);
});
test('buying attaches a restore code to the payment', async () => {
  assert.equal((await (await post(paid + '/api/buy', { plan: 'life' }, from())).json()).url, 'https://checkout.example/x');
  const c = bought.get('payment_intent_data[metadata][restore]'); assert.match(c, /^[B-Z]{4}-[B-Z]{4}-[B-Z]{4}$/);
  assert.equal(bought.get('metadata[restore]'), c); assert.ok(bought.get('payment_intent_data[description]').includes(c));
  assert.equal(bought.get('payment_intent_data[metadata][plan]'), 'life'); assert.equal(bought.get('success_url'), 'https://ruckus.example/?paid={CHECKOUT_SESSION_ID}');
  assert.equal((await post(paid + '/api/buy', { plan: 'constructor' }, from())).status, 400);
});
test('claiming a paid checkout gives a working pass and its code', async () => {
  const r = await (await post(paid + '/api/claim', { id: 'cs_paid' }, from())).json(); assert.equal(r.code, 'BCDF-GHJK-LMNP'); assert.equal(r.plan, 'year');
  assert.deepEqual(await (await post(paid + '/api/check', { token: r.token }, from())).json(), { ok: true });
  assert.deepEqual(await (await post(paid + '/api/check', { token: r.token + 'x' }, from())).json(), { ok: false });
  assert.equal((await post(paid + '/api/claim', { id: 'cs_unpaid' }, from())).status, 402);
});
test('restoring accepts messy typing', async () => {
  for (const code of ['BCDF-GHJK-LMNP', ' bcdf ghjk lmnp ', 'bcdfghjklmnp']) {
    const r = await post(paid + '/api/restore', { code }, from()); assert.equal(r.status, 200, code); const j = await r.json();
    assert.equal(j.plan, 'life'); assert.equal(j.code, 'BCDF-GHJK-LMNP'); assert.deepEqual(await (await post(paid + '/api/check', { token: j.token }, from())).json(), { ok: true });
  }
});
test('restoring refuses refunded, expired, unpaid and unknown codes', async () => {
  for (const [code, want] of [['BBBB-BBBB-BBBB', 402], ['CCCC-CCCC-CCCC', 410], ['DDDD-DDDD-DDDD', 402], ['FFFF-FFFF-FFFF', 404]]) assert.equal((await post(paid + '/api/restore', { code }, from())).status, want, code);
});
test('a pass stops working once its payment is refunded', async () => {
  const { token } = await (await post(paid + '/api/restore', { code: 'BCDF-GHJK-LMNP' }, from())).json(); PAYMENTS['BCDF-GHJK-LMNP'].refunded = true;
  try { assert.deepEqual(await (await post(paid + '/api/check', { token }, from())).json(), { ok: false }); } finally { PAYMENTS['BCDF-GHJK-LMNP'].refunded = false; }
});
test('a test-mode pass ends when real payments start, but a Stripe hiccup ends nothing', async () => {
  const { token } = await (await post(paid + '/api/restore', { code: 'BCDF-GHJK-LMNP' }, from())).json(), P = PAYMENTS['BCDF-GHJK-LMNP'];
  try {
    P.gone = 404; assert.deepEqual(await (await post(paid + '/api/check', { token }, from())).json(), { ok: false });
    for (P.gone of [401, 500]) assert.equal((await post(paid + '/api/check', { token }, from())).status, 500);
  } finally { delete P.gone; }
});
test('the page is told when payments are only a test', async () => {
  assert.equal((await (await fetch(paid + '/api/ping')).json()).test, true);
  const live = await run({ STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example' }); assert.equal((await (await fetch(live + '/api/ping')).json()).test, false);
});
test('the owner code opens everything, and changing it ends old owner passes', async () => {
  const base = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', APP_SECRET: 's' };
  const [a, b, short] = await Promise.all([run({ ...base, OWNER_CODE: 'Purple-Llama-77-Pizza' }), run({ ...base, OWNER_CODE: 'a-different-code-9' }), run({ ...base, OWNER_CODE: 'abc' })]), n = searches.length;
  const r = await post(a + '/api/restore', { code: ' purple-llama-77-PIZZA ' }); assert.equal(r.status, 200); const j = await r.json();
  assert.equal(j.plan, 'life'); assert.equal(j.exp, 0); assert.ok(!/llama/i.test(JSON.stringify(j) + Buffer.from(j.token.split('.')[0], 'base64url')));
  assert.deepEqual(await (await post(a + '/api/check', { token: j.token })).json(), { ok: true, owner: 1 }); assert.deepEqual(await (await post(b + '/api/check', { token: j.token })).json(), { ok: false });
  assert.equal((await post(a + '/api/restore', { code: 'purple-llama-77' })).status, 400); assert.equal((await post(short + '/api/restore', { code: 'abc' })).status, 400); assert.equal((await post(paid + '/api/restore', { code: '' }, from())).status, 400);
  assert.equal(searches.length, n);
});
test('a six digit owner code works, and guessing gets blocked for that visitor only', async () => {
  const u = await run({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', CLIENT_IP_HEADER: 'cf-connecting-ip', OWNER_CODE: '987654' });
  const me = from(), bad = from(), go = (code, h) => post(u + '/api/restore', { code }, h).then(r => r.status);
  for (let i = 0; i < 20; i++) assert.equal(await go('987654', me), 200);
  for (let i = 0; i < 10; i++) assert.equal(await go('10000' + i, bad), 400);
  assert.equal(await go('987654', bad), 429); assert.equal(await go('987654', me), 200);
});
test('owner perks need the owner code: crown, own room code and live counts', async () => {
  const u = await run({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', OWNER_CODE: 'owner-test-1', GIFT_CODES: 'life:' + require('crypto').scryptSync('BESTBCDFGHJKLMNP', 'ruckus-gift', 32).toString('base64url') });
  const key = async code => (await (await post(u + '/api/restore', { code })).json()), me = await key('owner-test-1'), gift = await key('BEST-BCDF-GHJK-LMNP'); assert.equal(me.owner, 1); assert.equal(gift.owner, undefined);
  for (const token of [undefined, 'x.y', gift.token]) { assert.equal((await post(u + '/api/room', { code: 'RUCK', token })).status, 403); assert.equal((await post(u + '/api/owner', { token })).status, 403); }
  const r = await (await post(u + '/api/room', { code: 'ruck', token: me.token })).json(); assert.equal(r.code, 'RUCK');
  assert.equal((await post(u + '/api/room', { code: 'RUCK', token: me.token })).status, 409); assert.equal((await post(u + '/api/room', { code: 'NO!', token: me.token })).status, 400);
  const stop = new AbortController(), es = await fetch(`${u}/api/room/RUCK/events?key=${r.key}`, { signal: stop.signal }), rd = es.body.getReader(); await rd.read();
  assert.equal((await post(u + '/api/room/RUCK/own?pid=pfaker1', { token: gift.token })).status, 403);
  assert.equal((await post(u + '/api/room/RUCK/send?pid=pfaker1', { own: 'Owner', d: { own: 'Owner' } })).status, 200); assert.deepEqual(JSON.parse(Buffer.from((await rd.read()).value).toString().slice(6)), { from: 'pfaker1', d: { own: 'Owner' } });
  assert.equal((await post(u + '/api/room/RUCK/own?pid=preal12', { token: me.token, title: ' King\u202e of games and much more ', badge: '<b>', line: 'x'.repeat(99) })).status, 200); assert.deepEqual(JSON.parse(Buffer.from((await rd.read()).value).toString().slice(6)), { from: 'preal12', own: 'King of games and mu', badge: '👑', line: 'x'.repeat(40) });
  await post(u + '/api/room/RUCK/own?pid=preal12', { token: me.token, title: 'Admin', badge: '🔥' }); assert.deepEqual(JSON.parse(Buffer.from((await rd.read()).value).toString().slice(6)), { from: 'preal12', own: 'Owner', badge: '🔥', line: '' });
  assert.deepEqual(await (await post(u + '/api/owner', { token: me.token })).json(), { rooms: 1, players: 0 }); stop.abort();
});
test('the admin code works on five devices only, and the list survives a restart', async () => {
  const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', APP_SECRET: 's', OWNER_CODE: 'owner-test-1', ADMIN_CODE: 'Admin-Test-7' }, dev = n => String(n).padStart(32, '0');
  let u = await run(env); const go = (n, code = ' admin-test-7') => post(u + '/api/restore', { code, dev: dev(n) });
  assert.equal((await post(u + '/api/restore', { code: 'admin-test-7' })).status, 400); assert.equal((await go(1, 'admin-test-8')).status, 400);
  const all = (await Promise.all([1, 2, 3, 4, 5, 6, 7].map(n => go(n)))).map(r => r.status); assert.deepEqual(all, [200, 200, 200, 200, 200, 409, 409]);
  u = await run(env); assert.equal((await go(8)).status, 409); const r = await go(3); assert.equal(r.status, 200); const me = await r.json(); assert.equal(me.admin, 1); assert.equal(me.owner, undefined);
  assert.deepEqual(await (await post(u + '/api/check', { token: me.token })).json(), { ok: true, admin: 1 }); for (const [p, b] of [['room', { code: 'RUCK' }], ['owner', {}]]) assert.equal((await post(u + '/api/' + p, { ...b, token: me.token })).status, 403);
  const boss = await (await post(u + '/api/restore', { code: 'owner-test-1' })).json(); assert.deepEqual(await (await post(u + '/api/owner', { token: boss.token })).json(), { rooms: 0, players: 0, admins: 5, spots: 5 });
  const old = me.token; u = await run({ ...env, ADMIN_CODE: 'another-code-1' }); assert.deepEqual(await (await post(u + '/api/check', { token: old })).json(), { ok: false }); assert.equal((await go(9, 'another-code-1')).status, 200);
  stripeDown = true; assert.equal((await go(10, 'another-code-1')).status, 503); stripeDown = false;
  const state = async x => (await (await fetch(await run({ ...env, ADMIN_CODE: undefined, ...x }) + '/api/ping')).json()).admin; assert.equal(await state({ ADMIN_CODE: 'abc' }), 'too short'); assert.equal(await state({ 'Admin-Code': 'hello-there' }), 'on'); assert.equal(await state({ ADMIN_CODE: 'OWNER-test-1' }), 'same as owner code');
});
test('businesses can leave a message, and only the owner can read or delete it', async () => {
  const u = await run({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', CLIENT_IP_HEADER: 'cf-connecting-ip', OWNER_CODE: 'owner-test-1' }), me = from(), m = { adult: true, name: ' Tony <b>Pizza ', site: 'pizza.example', email: 'tony@pizza.example', msg: '"'.repeat(400) };
  for (const x of [{ adult: false }, { name: '' }, { email: 'nope' }, { msg: 5 }]) assert.equal((await post(u + '/api/hello', { ...m, ...x }, me)).status, 400);
  for (const want of [200, 200, 200, 429]) assert.equal((await post(u + '/api/hello', m, me)).status, want);
  const { token } = await (await post(u + '/api/restore', { code: 'owner-test-1' }, from())).json(), read = b => post(u + '/api/inbox', b, from()); assert.equal((await read({})).status, 403);
  const { mail } = await (await read({ token })).json(); assert.equal(mail.length, 3); assert.equal(mail[0].name, 'Tony <b>Pizza'); assert.equal(mail[0].email, m.email); assert.ok(mail[0].msg.length > 100); for (const x of Object.values(products.ruckus_inbox.metadata)) assert.ok(x.length <= 500);
  assert.equal((await (await read({ token, del: mail[0].id })).json()).mail.length, 2);
  for (let i = 0; i < 28; i++) assert.equal((await post(u + '/api/hello', m, from())).status, 200); assert.equal((await post(u + '/api/hello', m, from())).status, 409);
  assert.equal((await post(free + '/api/hello', m)).status, 404);
});
test('gift codes give their own plan free, and removing one ends its passes', async () => {
  const mix = c => require('crypto').scryptSync(c, 'ruckus-gift', 32).toString('base64url'), B = 'BCDFGHJKLMNP', base = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_API: fakeUrl, PUBLIC_URL: 'https://ruckus.example', APP_SECRET: 's' };
  const all = ['life:' + mix('BEST' + B), 'year:' + mix('YEAR' + B), 'day:' + mix('DAY' + B)], [a, b] = await Promise.all([run({ ...base, GIFT_CODES: all.join() }), run({ ...base, GIFT_CODES: all[0] })]), n = searches.length;
  for (const [word, plan, days] of [['BEST', 'life', 0], ['YEAR', 'year', 365], ['DAY', 'day', 1]]) {
    const r = await post(a + '/api/restore', { code: word.toLowerCase() + '-bcdf ghjk-LMNP' }); assert.equal(r.status, 200, word); const j = await r.json(); assert.equal(j.plan, plan);
    assert.ok(days ? Math.abs(j.exp - Date.now() - days * 864e5) < 5000 : j.exp === 0, word);
    assert.deepEqual(await (await post(a + '/api/check', { token: j.token })).json(), { ok: true }); assert.deepEqual(await (await post(b + '/api/check', { token: j.token })).json(), { ok: plan === 'life' });
  }
  for (const code of ['BEST-BBBB-BBBB-BBBB', 'DAY-BCDF-GHJK-LMNB', 'YEAR']) assert.equal((await post(a + '/api/restore', { code })).status, 400, code);
  assert.equal((await post(b + '/api/restore', { code: 'DAY' + B })).status, 400); assert.equal(searches.length, n);
});
test('a sponsor banner comes from settings, and unsafe links are dropped', async () => {
  const ad = async env => (await (await fetch(await run(env) + '/api/ping')).json()).ad;
  assert.deepEqual(await ad({ AD_TITLE: 'Tony <Pizza>', AD_TEXT: 'Two for one', AD_LINK: 'https://pizza.example/a' }), { title: 'Tony <Pizza>', text: 'Two for one', link: 'https://pizza.example/a' });
  for (const env of [{}, { AD_TITLE: 'x' }, { AD_TITLE: 'x', AD_LINK: 'javascript:alert(1)' }, { AD_LINK: 'https://pizza.example' }]) assert.equal(await ad(env), null);
  assert.equal((await ad({ AD_TITLE: 'x'.repeat(500), AD_LINK: 'https://a.example' })).title.length, 60);
});
test('odd codes never reach Stripe', async () => {
  const n = searches.length; for (const code of ["BCDF' OR status:'x", '', null, { a: 1 }, 'AAAA-AAAA-AAAA', 'B'.repeat(500)]) assert.equal((await post(paid + '/api/restore', { code }, from())).status, 400);
  assert.equal(searches.length, n);
});
test('limits apply per visitor, not to everyone at once', async () => {
  const a = from(), b = from(); let last; for (let i = 0; i < 11; i++) last = (await post(paid + '/api/room', {}, a)).status;
  assert.equal(last, 429); assert.equal((await post(paid + '/api/room', {}, b)).status, 200);
});
