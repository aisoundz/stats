/* qa/tipoff-alarm.js — the tip-off alarm catches what went out on 22 Dec 2026.

   The fixture is that day's real email: 17 listed games under "and 3 more
   today" and "4 rooms today", a full season line in the STATS box, and
   "See you at first pitch" on a day whose first game was football. The
   alarm must name every one of those, and must stay quiet on a corrected
   copy, or it is an alarm that cries wolf and gets muted.               */
const fs = require('fs');
const path = require('path');
const { inspect } = require('../host/tipoff-alarm.js');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok   ' + m); }
                       else { fail++; console.log('  FAIL ' + m); } };

const bad = fs.readFileSync(path.join(__dirname, 'fixtures', 'tipoff-2026-12-22.html'), 'utf8');
const SUBJECT = 'Delaware at Miami (OH), and 3 more today';

console.log('== the 22 Dec email, as sent');
const r = inspect({ subject: SUBJECT, html: bad, railCount: 17,
                    firstTipISO: '2026-12-22T18:30:00Z', finishedAt: '2026-12-22T17:09:51Z' });
const has = (re) => r.problems.some((p) => re.test(p));
ok(r.rows === 17, `counts the 17 listed games (got ${r.rows})`);
ok(has(/subject says "and 3 more today"/), 'catches the subject\'s "and 3 more today"');
ok(has(/body says "4 rooms today"/), 'catches the body\'s "4 rooms today"');
ok(has(/STATS box holds "65\/103/), 'catches the season line in the STATS box');
ok(has(/See you at first pitch.*kickoff/), 'catches "first pitch" on a football-first day');
ok(!has(/after the first game/), 'does not call a 09:09 send late for a 10:30 game');

console.log('== the same email, sent after it went stale');
const r2 = inspect({ subject: SUBJECT, html: bad, railCount: 4,
                     firstTipISO: '2026-12-22T18:30:00Z', finishedAt: '2026-12-22T18:45:00Z' });
ok(r2.problems.some((p) => /lists 17 game\(s\) but the site offers 4/.test(p)), 'catches rows that disagree with the rail');
ok(r2.problems.some((p) => /after the first game started/.test(p)), 'catches a send that finished after the first game');

console.log('== a corrected copy is quiet');
const good = bad
  .replace('4 rooms today', '17 rooms today')
  .replace('>65/103, 1,121 YDS, 7 TD, 1 INT<', '>1,121<')
  .replace('>234/341, 2,795 YDS, 23 TD, 5 INT<', '>2,795<')
  .replace('See you at first pitch.', 'See you at kickoff.');
const r3 = inspect({ subject: 'Delaware at Miami (OH), and 16 more today', html: good, railCount: 17,
                     firstTipISO: '2026-12-22T18:30:00Z', finishedAt: '2026-12-22T17:09:51Z' });
ok(r3.problems.length === 0, 'no problems on a corrected copy' + (r3.problems.length ? ': ' + r3.problems.join('; ') : ''));
const r4 = inspect({ subject: 'One room today on Stats Gametime', html: good.replace('See you at kickoff.', 'See you at 10:30 AM PT.'),
                     railCount: 17, firstTipISO: null, finishedAt: null });
ok(r4.problems.some((p) => /"One room today"/.test(p)), 'reads a spelled-out count ("One room today") too');
ok(!r4.problems.some((p) => /signs off/.test(p)), 'a clock-time sign-off is always fine');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
