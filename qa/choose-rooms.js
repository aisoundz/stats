/* qa/choose-rooms.js: a full day must not spend every room before dinner. */
const { chooseRooms, isEvening } = require('../host/choose-rooms.js');
let fail = 0; const ok = (n, c, d) => { if (!c) fail++; console.log(`  ${c ? 'ok  ' : 'FAIL'} ${n}${c ? '' : '  ' + JSON.stringify(d)}`); };
const g = (id, sport, iso, nets) => ({ nightId: id, sport, tip: new Date(iso), nets });
const ids = (a) => a.map(x => x.nightId).join(' ');
const O = { want: 4, minGapMin: 30 };
const xmas = [ g('sa-ny','basketball','2026-12-25T17:00Z',['ABC']), g('gb-chi','football','2026-12-25T18:00Z',['Netflix']),
  g('mia-bos','basketball','2026-12-25T19:30Z',['ABC']), g('buf-den','football','2026-12-25T21:30Z',['Netflix']),
  g('phi-lal','basketball','2026-12-25T22:00Z',['ABC']), g('okc-min','basketball','2026-12-26T01:00Z',['ABC']),
  g('lar-sea','football','2026-12-26T01:15Z',['FOX']), g('den-gs','basketball','2026-12-26T03:30Z',['ESPN']) ];
const x = chooseRooms(xmas, O);
ok('Christmas has an evening room', x.some(isEvening), ids(x));
ok('and still opens in the morning', x[0].nightId === 'sa-ny', ids(x));
ok('two of each sport', x.filter(r => r.sport === 'football').length === 2 && x.length === 4, ids(x));
ok('no two inside the gap', x.every((r, i) => !i || r.tip - x[i-1].tip >= 30*60000), ids(x));
const day = xmas.slice(0, 4);
ok('a day with no evening game still fills', chooseRooms(day, O).length === 4, ids(chooseRooms(day, O)));
const mlb = Array.from({ length: 12 }, (_, i) => g('m'+i, 'baseball', new Date(Date.UTC(2026,8,17,16+i)).toISOString(), ['MLB.TV']));
const tnf = chooseRooms(mlb.concat(g('tnf','football','2026-09-18T00:15Z',['Prime Video'])), O);
ok('Thursday football is never crowded out by baseball', tnf.some(r => r.nightId === 'tnf'), ids(tnf));
const sat = chooseRooms([ g('uva','football','2026-12-26T17:00Z',['ABC']), g('ill','football','2026-12-26T20:30Z',['ABC']),
  g('wsh','football','2026-12-27T01:00Z',['NFL Net']), g('phx','basketball','2026-12-27T01:00Z',['NBA TV']) ], O);
ok('the evening room never costs a sport its only game', sat.some(r => r.nightId === 'phx'), ids(sat));
const sun = chooseRooms([ g('che','soccer','2026-12-27T14:00Z',['USA Net']), g('nfo','soccer','2026-12-27T16:30Z',['USA Net']),
  g('tb','football','2026-12-27T18:00Z',['CBS']), g('sf','football','2026-12-27T21:25Z',['CBS']), g('jax','football','2026-12-28T01:20Z',['NBC']),
  g('mem','basketball','2026-12-28T02:00Z',['NBA TV']) ], O);
ok('soccer gets one room on an NFL Sunday, football gets two', sun.filter(r => r.sport === 'soccer').length === 1 && sun.filter(r => r.sport === 'football').length === 2, ids(sun));
ok('and not the 6am one', !sun.some(r => r.nightId === 'che'), ids(sun));
ok('an empty day is empty', chooseRooms([], O).length === 0);
ok('one room means the evening one', isEvening(chooseRooms(xmas, { want: 1, minGapMin: 30 })[0]));
console.log('\n  Christmas would have been: ' + ids(x)); console.log(`\n${fail ? 'RED' : 'GREEN'}  ${fail} failed`); process.exit(fail ? 1 : 0);
