#!/usr/bin/env node
/* TIP-OFF ALARM: "Did today's email go out, on time, and say true things?"

   WHY THIS EXISTS. On 22 Dec 2026 the tip-off went out listing 17 games
   under a subject saying "and 3 more today" and a paragraph saying "4 rooms
   today", with a quarterback's whole season line in the big-number box and
   "See you at first pitch" on a day with no baseball. Every job was green.
   The jobs that check the email (check-draft.js, tipoff-verify.js) write to
   log files on the Jetson that nobody reads, and they die with the Jetson.

   So this runs on GitHub (.github/workflows/tipoff-alarm.yml) after the
   latest possible send (10:45 PT), and reads what MailerLite actually SENT,
   not what the Jetson meant to send.

   It alarms when slate/{date} offers rooms and:
     - no tip-off campaign was sent today, or it finished after the first game
     - the words disagree with the rows: "N rooms today", "and N more today"
     - the rows disagree with the rail (slate/{date}.games)
     - a STATS box holds more than one figure
     - "See you at X" names a different start than the first game's

   Sunday belongs to the weekly note: a Sunday with any campaign sent today
   is fine. A day with nothing on the rail expects no email and is quiet.

   Delivered means Telegram {"ok":true} AND Resend returned an id; otherwise
   exit 3, the run goes red, and GitHub emails the owner.

   Usage:
     node host/tipoff-alarm.js            check today (America/Los_Angeles)
     DATE=2026-12-22 node host/tipoff-alarm.js
     node host/tipoff-alarm.js --test     one labelled TEST message
   Env: MAILERLITE_API_KEY, FIREBASE_SERVICE_ACCOUNT, TELEGRAM_TOKEN,
        TELEGRAM_CHAT_ID, RESEND_API_KEY, ALERT_EMAIL
   Exit: 0 fine or alarm delivered . 1 could not check . 3 alarm NOT delivered
*/
'use strict';
const { notify } = require('./alarm-notify.js');

const DATE = process.env.DATE ||
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

const COMPACT = /^[-+]?[\d,]*\.?\d+%?$/;
const strip = (h) => String(h).replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (s) => (/^\d+$/.test(s) ? Number(s) : WORDNUM[String(s).toLowerCase()]);

/* Pure: everything wrong with one sent tip-off. No network, so qa/tipoff-alarm.js
   can run it against the real 22 Dec email. */
function inspect({ subject, html, railCount, firstTipISO, finishedAt }) {
  const problems = [];
  const rows = (html.match(/Game Night #/g) || []).length;
  if (railCount != null && rows !== railCount)
    problems.push(`the email lists ${rows} game(s) but the site offers ${railCount}`);

  const text = strip(html);
  for (const [where, s] of [['subject', subject], ['body', text]]) {
    for (const m of String(s).matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) rooms? today/gi)) {
      if (num(m[1]) !== rows) problems.push(`the ${where} says "${m[0]}" over ${rows} listed game(s)`);
    }
    for (const m of String(s).matchAll(/\band (\d+) more today/gi)) {
      if (Number(m[1]) !== rows - 1) problems.push(`the ${where} says "${m[0]}" over ${rows} listed game(s)`);
    }
  }

  const st = html.match(/>\s*STATS\s*<\/div>([\s\S]*?)<\/table>/);
  if (st) {
    for (const m of st[1].matchAll(/font-size:34px[^>]*>([^<]*)</g)) {
      const v = m[1].trim();
      if (!COMPACT.test(v)) problems.push(`a STATS box holds "${v}", not one figure`);
    }
  }

  const so = text.match(/See you at ([^.]+)\./);
  const first = text.match(/Game Night #\d+ · \S+ .*? ((?:Tip-off|Kickoff|Kick-off|Puck drop|First pitch|Start)) \d/);
  if (so && first) {
    const said = so[1].trim().toLowerCase(), want = first[1].toLowerCase();
    const isTime = /^\d{1,2}:\d{2}\s*[ap]m(\s*pt)?$/i.test(said);
    if (!isTime && want !== 'start' && said !== want)
      problems.push(`it signs off "See you at ${so[1].trim()}" but the first game's start is a ${want}`);
  }

  if (firstTipISO && finishedAt && new Date(finishedAt) > new Date(firstTipISO))
    problems.push(`it finished sending at ${finishedAt} UTC, after the first game started (${firstTipISO})`);
  return { rows, problems };
}

async function ml(pathq) {
  const r = await fetch('https://connect.mailerlite.com/api/' + pathq, {
    headers: { authorization: `Bearer ${process.env.MAILERLITE_API_KEY}`, accept: 'application/json' },
  });
  if (!r.ok) throw new Error(`MailerLite HTTP ${r.status} on ${pathq.split('?')[0]}`);
  return r.json();
}

async function rail() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  const admin = require('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  const s = await admin.firestore().doc(`slate/${DATE}`).get();
  const games = (s.exists && s.data().games) || [];
  const tips = games.map((g) => g.tipISO).filter(Boolean).sort();
  return { count: games.length, firstTip: tips[0] || null };
}

async function main() {
  if (process.argv.includes('--test')) {
    const ok = await notify(`STATS tip-off alarm: TEST from ${process.env.GITHUB_ACTIONS ? 'GitHub Actions' : 'a manual run'}. If you can read this, the alarm can reach you. Nothing is wrong.`, 'stats-tipoff-alarm/1');
    process.exit(ok ? 0 : 3);
  }
  if (!process.env.MAILERLITE_API_KEY) {
    const ok = await notify('STATS tip-off alarm: MAILERLITE_API_KEY is not set, so today\'s email cannot be checked. Look at the tipoff-alarm workflow in aisoundz/stats.', 'stats-tipoff-alarm/1');
    process.exit(ok ? 1 : 3);
  }

  let r, sent;
  try {
    r = await rail();
    const list = await ml('campaigns?filter%5Bstatus%5D=sent&limit=25');
    sent = (list.data || []).filter((c) => String(c.finished_at || '').slice(0, 10) >= DATE.slice(0, 10)
      && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })
           .format(new Date(String(c.finished_at).replace(' ', 'T') + 'Z')) === DATE);
  } catch (e) {
    console.error('could not check: ' + e.message);
    const ok = await notify(`STATS tip-off alarm: could not check today's email (${e.message}). The check itself is broken. Look at the tipoff-alarm workflow in aisoundz/stats.`, 'stats-tipoff-alarm/1');
    process.exit(ok ? 1 : 3);
  }

  console.log(`${DATE}  rail: ${r.count} room(s)  first game: ${r.firstTip || '-'}  campaigns sent today: ${sent.map((c) => c.name).join(' | ') || 'none'}`);
  if (r.count === 0) { console.log('nothing on the rail, so no email is expected'); return; }

  const tip = sent.find((c) => /^Tip-off/i.test(c.name));
  const sunday = new Date(DATE + 'T12:00:00Z').getUTCDay() === 0;
  if (!tip) {
    if (sunday && sent.length) { console.log('Sunday, and the weekly note went out instead: fine'); return; }
    const ok = await notify(`STATS ALARM: no tip-off email went out today (${DATE}), and the site offers ${r.count} room(s).\n\n` +
      'First look: ssh higherthan7, tail ~/gamenight-logs/email-send.log and tipoff-daily.log.', 'stats-tipoff-alarm/1');
    console.log('ALARM: not sent');
    process.exit(ok ? 0 : 3);
  }

  const full = await ml('campaigns/' + tip.id);
  const em = ((full.data || {}).emails || [])[0] || {};
  const { rows, problems } = inspect({
    subject: em.subject || '', html: em.content || '', railCount: r.count,
    firstTipISO: r.firstTip, finishedAt: String(full.data.finished_at || '').replace(' ', 'T') + 'Z',
  });
  console.log(`"${em.subject}"  rows: ${rows}  sent to ${(em.stats || {}).sent ?? '?'}`);
  if (!problems.length) { console.log('healthy: it went out and says true things'); return; }

  const msg = `STATS ALARM: today's tip-off email ("${em.subject}") went out with ${problems.length} problem(s):\n` +
    problems.map((p) => ' - ' + p).join('\n') +
    '\n\nIt has already been sent. The words come from host/compose-tipoff.js; the rows from slate/' + DATE + '.';
  problems.forEach((p) => console.log('PROBLEM: ' + p));
  const ok = await notify(msg, 'stats-tipoff-alarm/1');
  process.exit(ok ? 0 : 3);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { inspect };
