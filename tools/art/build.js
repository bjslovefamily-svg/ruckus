// Draws every game picture to public/art/<id>.webp. Needs Playwright with Chromium: node tools/art/build.js [id ...]
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const root = path.join(__dirname, '../..'), html = fs.readFileSync(root + '/public/index.html', 'utf8'), font = fs.readFileSync(root + '/public/figtree.woff2').toString('base64');
const games = [...html.matchAll(/^\{id:'(\w+)',n:'([^']+)'.*?col:'(#\w+)'/gm)].map(m => m.slice(1)), line = html.split('\n').find(l => l.startsWith("...['bumper|"));
for (const m of line.matchAll(/'(\w+)\|([^|]+)\|\d\|(#\w+)\|/g)) games.push(m.slice(1));
const clay = (id, sd, k, sh) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-260" y="-260" width="720" height="720" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${sd}" result="h"/><feDiffuseLighting in="h" surfaceScale="${k}" diffuseConstant="1.05" lighting-color="#fffaf2" result="d"><feDistantLight azimuth="238" elevation="58"/></feDiffuseLighting><feComposite in="SourceGraphic" in2="d" operator="arithmetic" k1=".86" k2=".24" result="lit"/><feSpecularLighting in="h" surfaceScale="${k}" specularConstant=".5" specularExponent="20" lighting-color="#fff" result="p"><feDistantLight azimuth="238" elevation="52"/></feSpecularLighting><feComposite in="lit" in2="p" operator="arithmetic" k2="1" k3=".42" result="o"/><feComposite in="o" in2="SourceAlpha" operator="in" result="obj"/><feGaussianBlur in="SourceAlpha" stdDeviation="${sh}"/><feOffset dx="${sh * .5}" dy="${sh * 1.1}"/><feColorMatrix values="0 0 0 0 .09 0 0 0 0 .04 0 0 0 0 .2 0 0 0 .34 0" result="sh"/><feMerge><feMergeNode in="sh"/><feMergeNode in="obj"/></feMerge></filter>`;
(async () => {
  const only = process.argv.slice(2), todo = games.filter(g => !only.length || only.includes(g[0])), out = root + '/public/art/'; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(), work = async () => {
    const p = await b.newPage({ viewport: { width: 200, height: 240 }, deviceScaleFactor: 2.4 }); p.on('pageerror', e => { console.error(e.message); process.exitCode = 1; });
    await p.setContent(`<style>@font-face{font-family:Fig;src:url(data:font/woff2;base64,${font});font-weight:100 900}*{margin:0}svg{display:block}</style><div id="x"></div>`);
    await p.evaluate(() => document.fonts.load('900 30px Fig')); await p.addScriptTag({ path: __dirname + '/scenes.js' });
    for (let g; (g = todo.shift());) {
      const url = await p.evaluate(async ([[id, name, col], defs]) => {
        const rgb = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16)), dark = k => `rgb(${rgb.map(v => Math.round(v * k)).join()})`, N = name.toUpperCase();
        let L = [N]; if (N.length > 11 && N.includes(' ')) { const w = N.split(' '); let best = 99; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), c = w.slice(i).join(' '), m = Math.max(a.length, c.length); if (m < best) { best = m; L = [a, c]; } } }
        document.getElementById('x').innerHTML = `<svg id="s" width="200" height="240" viewBox="0 0 200 240"><defs>${defs}<linearGradient id="bg" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#1a0f3c" stop-opacity=".25"/></linearGradient><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dark(.34)}" stop-opacity="0"/><stop offset=".55" stop-color="${dark(.34)}" stop-opacity=".8"/><stop offset="1" stop-color="${dark(.28)}"/></linearGradient><linearGradient id="ink" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#fff"/><stop offset="1" stop-color="#ffe9b0"/></linearGradient></defs><rect width="200" height="240" fill="${col}"/><rect width="200" height="240" fill="url(#bg)"/>${ART[id]}<rect y="${L.length>1?158:172}" width="200" height="${L.length>1?82:68}" fill="url(#fade)"/><g id="t"></g></svg>`;
        for (const e of document.querySelectorAll('.s')) { const q = e.getBBox(), m = e.getCTM(), k = Math.hypot(m.a, m.b), h = e.dataset.w ? e.dataset.w / 2 : Math.min(q.width, q.height) / 2; e.setAttribute('filter', `url(#${h < 5 ? 'c1' : h < 14 ? 'c2' : 'c3'})`); void k; }
        const t = document.getElementById('t'), two = L.length > 1, mk = (s, y, z, extra) => `<text x="100" y="${y}" font-family="Fig" font-weight="900" font-size="${z}" text-anchor="middle" letter-spacing="-.3" ${extra}>${s}</text>`;
        t.innerHTML = L.map(s => mk(s, 0, 100, '')).join(''); const wide = Math.max(...[...t.children].map(e => e.getComputedTextLength())), z = Math.min(two ? 27 : 40, 18200 / wide), ys = two ? [230 - z * .94, 230] : [225];
        t.innerHTML = L.map((s, i) => [4, 3, 2, 1].map(d => mk(s, ys[i] + d, z, `fill="${dark(.12)}"`)).join('') + mk(s, ys[i], z, 'fill="url(#ink)"')).join('');
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return 1;
      }, [g, clay('c1', 1.1, 1.8, 1) + clay('c2', 2.6, 3.6, 2) + clay('c3', 5, 7, 3.4)]); void url;
      const png = (await p.screenshot()).toString('base64');
      const webp = await p.evaluate(async d => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', .84).split(',')[1]; }, png);
      fs.writeFileSync(out + g[0] + '.webp', Buffer.from(webp, 'base64'));
    }
  };
  await Promise.all([work(), work(), work()]); await b.close(); console.log(games.length + ' games, ' + fs.readdirSync(out).length + ' pictures');
})();
