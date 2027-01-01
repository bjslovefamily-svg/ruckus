// Plays the arcade rules without a screen, using the real code from the page.
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const h = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8'), from = h.indexOf('const FW=1600'), to = h.indexOf('/* realistic-looking surfaces');
const { makeSim, stepSim, snap } = new Function('R', 'pick', h.slice(from, to) + ';return{makeSim,stepSim,snap}')(n => Math.floor(Math.random() * n), a => a[Math.floor(Math.random() * a.length)]);
const play = (id, ps, inp = () => ({})) => { const Z = makeSim(id, ps); let biggest = 0, i = 0; while (!Z.over && Z.t < 200) { stepSim(Z, 1 / 120, inp(Z)); if (i++ % 12 === 0) biggest = Math.max(biggest, JSON.stringify(snap(Z)).length); } return { Z, biggest }; };
const bots = n => Array.from({ length: n }, (_, i) => ({ c: i, bot: 1 })), NEW = ['coins', 'tag', 'crown', 'beam', 'trail'];
for (const id of ['bumper', 'paint', 'hail', 'kick', 'kart', ...NEW]) test(id + ' always finishes with sensible scores', () => {
  for (const n of [2, 4, 8]) for (let k = 0; k < 4; k++) {
    const { Z, biggest } = play(id, bots(n)); assert.ok(Z.over, `${n} players never finished`); assert.ok(Z.A.every(o => Number.isFinite(o.x + o.y + o.s)), 'bad number'); assert.ok(Math.max(...Z.A.map(o => o.s)) > 0 || id === 'kick'); assert.ok(biggest < 15000, 'update too big: ' + biggest);
  }
});
for (const id of NEW) test(id + ' copes with someone who never touches the controls', () => { const { Z } = play(id, [{ c: 0 }, ...bots(3)]); assert.ok(Z.over); });
test('a round stops soon after the only person is out', () => { for (const id of ['tag', 'beam', 'trail']) { const { Z } = play(id, [{ c: 0 }, ...bots(3)]); if (Z.A[0].out) assert.ok(Z.A[0].s < 99); } });
test('jumping clears the beam and standing still does not', () => {
  const Z = makeSim('beam', [{ c: 0 }, { c: 1 }]); Z.A[0].x = 1120; Z.A[0].y = 450; Z.A[1].x = 480; Z.A[1].y = 450; Z.t = 3; Z.an = -.15;
  for (let i = 0; i < 40; i++) stepSim(Z, 1 / 120, { 0: [0, 0, 1] }); assert.equal(Z.A[0].out, 0);
  Z.an = -.15; Z.A[0].on = 0; Z.A[0].cd = 5; for (let i = 0; i < 40 && !Z.over; i++) stepSim(Z, 1 / 120, {}); assert.equal(Z.A[0].out, 1);
});
test('a dash makes someone drop coins, and a touch passes the bomb and the crown', () => {
  let Z = makeSim('coins', [{ c: 0 }, { c: 1 }]); Z.coins = Array.from({ length: 10 }, () => ({ x: 60, y: 860, v: 1 })); Object.assign(Z.A[0], { x: 700, y: 300, a: 0 }); Object.assign(Z.A[1], { x: 790, y: 300, s: 5 });
  for (let i = 0; i < 12; i++) stepSim(Z, 1 / 120, { 0: [1, 0, 1] }); assert.equal(Z.A[1].s, 2);
  for (const id of ['tag', 'crown']) { Z = makeSim(id, [{ c: 0 }, { c: 1 }]); Z.it = 0; Object.assign(Z.A[0], { x: 700, y: 300 }); Object.assign(Z.A[1], { x: 740, y: 300 }); stepSim(Z, 1 / 120, {}); assert.equal(Z.it, 1, id); }
});
