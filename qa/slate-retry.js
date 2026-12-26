/* qa/slate-retry.js — ONE MISSED READ MUST NOT LAST ALL NIGHT.

   25 Dec 2026: a phone on two bars said "No game tonight" over a slate with
   four rooms on it, one of them live. loadSlate() ran once and never again.

       node qa/slate-retry.js [index-test.html]
       node qa/slate-retry.js --sabotage      # must go RED
*/
const { firefox } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const SAB = process.argv.includes('--sabotage');
const TARGET = path.basename(process.argv.slice(2).find(a => /\.html$/.test(a)) || 'index-test.html');
let pass = 0, fail = 0;
const ok = (n, c, d) => { c ? pass++ : fail++; console.log(`  ${c ? 'ok  ' : 'FAIL'} ${n}${c ? '' : '   ' + JSON.stringify(d)}`); };
(async () => {
  const srv = http.createServer((q, r) => {
    try { r.end(fs.readFileSync(path.join(ROOT, q.url.split('?')[0].replace(/^\//, '')))); }
    catch (_) { r.statusCode = 404; r.end(''); } }).listen(0);
  let file = TARGET;
  if (SAB) {
    const s = fs.readFileSync(path.join(ROOT, TARGET), 'utf8');
    const o = s.replace('async function slateRetry(){', 'async function slateRetry(){ return false;');
    if (o === s) { console.log('sabotage target moved'); process.exit(1); }
    file = '_sabotage-slate-retry.html'; fs.writeFileSync(path.join(ROOT, file), o);
  }
  const b = await firefox.launch(); const p = await (await b.newContext()).newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.route(u => !/127\.0\.0\.1/.test(u.hostname), r => r.abort());
  await p.goto(`http://127.0.0.1:${srv.address().port}/${file}`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => typeof SLATE !== 'undefined' && typeof paintHeroRibbon === 'function' && typeof SLATE_RETRY !== 'undefined');
  await p.waitForTimeout(1500);
  const txt = () => p.evaluate(async () => { await paintHeroRibbon(); return document.getElementById('heroRibbon').innerText; });
  const t0 = await txt();
  ok('an unread slate never says "No game tonight"', !/No game tonight/i.test(t0), t0);

  /* A database that is down, then comes back. */
  await p.evaluate(() => {
    const tip = new Date(Date.now() - 2 * 3600e3).toISOString();
    const g = (id, ev, a, h) => ({ nightId: id, espnEvent: ev, away: a, home: h, awayAbbr: a.slice(0,3).toUpperCase(),
      homeAbbr: h.slice(0,3).toUpperCase(), tipISO: tip, sport: 'football', league: 'nfl', gn: '1' });
    window.__down = true; window.__reads = 0;
    window.__SB_DB = {}; window.__SB_FS = { doc: (_d, ...x) => x.join('/'), getDoc: async (k) => {
      window.__reads++; if (window.__down) throw new Error('client is offline');
      if (/^slate\//.test(k)) return { exists: () => true, data: () => ({ games: [g('s-a','1','Packers','Bears'), g('s-b','2','Bills','Broncos')] }) };
      return { exists: () => false, data: () => null }; } };
    SLATE.loaded = false; SLATE.games = []; SLATE_RETRY.busy = false; SLATE_RETRY.fails = 0;
  });
  await p.evaluate(() => slateRetry());
  const t1 = await txt();
  ok('a failed read says so', /Still loading/i.test(t1), t1);
  await p.evaluate(() => { window.__down = false; });
  await p.waitForTimeout(10500);
  const r = await p.evaluate(() => ({ loaded: SLATE.loaded, tiles: document.querySelectorAll('#gameRail [data-slate]').length }));
  ok('the slate comes back with nobody touching the phone', r.loaded && r.tiles === 2, r);
  const n = await p.evaluate(() => window.__reads); await p.waitForTimeout(9000);
  ok('and it stops reading once loaded', n === await p.evaluate(() => window.__reads), n);

  await p.evaluate(() => { SLATE.loaded = false; SLATE.games = []; window.dispatchEvent(new Event('online')); });
  await p.waitForTimeout(1500);
  ok('coming back online retries at once', await p.evaluate(() => SLATE.loaded));

  /* The hero's score belongs to the hero's game. */
  const sc = await p.evaluate(async () => {
    const tip = new Date(Date.now() - 2 * 3600e3).toISOString();
    TONIGHT = { nightId: 's-b', espnEvent: '2', tipISO: tip, awayAbbr: 'BUF', homeAbbr: 'DEN', sport: 'football' };
    GS.ok = true; GS.ev = '1'; GS.detail = 'Final'; GS.teams = [{ home: true, score: 91 }, { home: false, score: 93 }];
    TICK.by = { 2: { state: 'in', detail: '11:30 - 4th', as: '10', hs: '9' } };
    await paintHeroRibbon(); return document.getElementById('heroRibbon').innerText; });
  ok('the hero never wears another game\'s score', /10\D+9/.test(sc) && !/93/.test(sc) && !/Final/.test(sc), sc);
  ok('no page errors', !errs.length, errs);
  await b.close(); srv.close(); if (SAB) fs.unlinkSync(path.join(ROOT, file));
  console.log(`\n${fail ? 'RED' : 'GREEN'}  ${pass} passed, ${fail} failed   [${file}]`); process.exit(fail ? 1 : 0);
})();
