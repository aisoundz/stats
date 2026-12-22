#!/usr/bin/env node
/* SLATE ALARM: "ESPN has games today, and we offer no rooms."

   WHY THIS EXISTS. From 20 Nov to 22 Dec 2026 the Jetson could not reach
   ESPN. Every slate built with zero rows and nobody heard about it for a
   month. Every timer was green, because a builder that fails at 03:00
   reports to a log file on the same machine that just lost its network.

   So this runs on GitHub's servers (.github/workflows/slate-alarm.yml), not
   on the Jetson. It checks the EFFECT: the slate/{date} doc the player app
   actually reads. It does not check any exit code or log line.

   It asks two independent sources:
     ESPN       how many games exist today across every league we know
     Firestore  how many rooms slate/{date}.games offers (the rail)
   Alarm when ESPN > 0 and rooms == 0, or when the doc is missing.
   A day ESPN says is empty is quiet, not an outage, and does not alarm.

   An alarm is only real if it arrives. A Telegram send that is not
   {"ok":true} fails the run (exit 3), so GitHub marks it red and emails the
   repo owner. The old pattern, curl >/dev/null || true, could be silent for
   a month.

   Usage:
     node host/slate-alarm.js              check today (America/Los_Angeles)
     DATE=2026-12-22 node host/slate-alarm.js
     node host/slate-alarm.js --test       send one labelled TEST message,
                                           proving the delivery path
   Env: FIREBASE_SERVICE_ACCOUNT, TELEGRAM_TOKEN, TELEGRAM_CHAT_ID, RESEND_API_KEY, ALERT_EMAIL
   Exit: 0 healthy or alarm delivered . 1 could not check . 3 alarm NOT delivered
*/
'use strict';
const { LEAGUES } = require('./leagues.js');

const DATE = process.env.DATE ||
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const TEST = process.argv.includes('--test');

async function telegram(text){
  const tok = process.env.TELEGRAM_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if(!tok || !chat){ console.error('ALARM NOT DELIVERED: TELEGRAM_TOKEN / TELEGRAM_CHAT_ID not set'); return false; }
  try{
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if(j.ok === true){ console.log('telegram: delivered'); return true; }
    console.error(`ALARM NOT DELIVERED: telegram answered HTTP ${r.status} ${j.description || ''}`);
    return false;
  }catch(e){ console.error('ALARM NOT DELIVERED: ' + (e.cause || e).toString()); return false; }
}

/* Email through Resend to ALERT_EMAIL (a secret: this repo is public, so the
   address never appears in it). Delivered means Resend returned a message id. */
async function email(text){
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if(!key || !to){ console.error('EMAIL NOT DELIVERED: RESEND_API_KEY / ALERT_EMAIL not set'); return false; }
  try{
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': 'stats-slate-alarm/1' },
      body: JSON.stringify({ from: 'Ops alarms <alerts@mail.financewisdom.io>', to: [to],
                             subject: text.split('\n')[0].slice(0, 140), text }),
    });
    const j = await r.json().catch(() => ({}));
    if(j.id){ console.log('email: delivered'); return true; }
    console.error(`EMAIL NOT DELIVERED: resend answered HTTP ${r.status} ${j.message || ''}`);
    return false;
  }catch(e){ console.error('EMAIL NOT DELIVERED: ' + (e.cause || e).toString()); return false; }
}

/* Try BOTH channels, always. Delivered only if both were, so a broken
   channel turns the run red instead of rotting quietly. */
async function notify(text){
  const t = await telegram(text);
  const m = await email(text);
  return t && m;
}

async function espnCount(){
  const ymd = DATE.replace(/-/g, '');
  const per = {}, errors = [];
  for(const [key, L] of Object.entries(LEAGUES)){
    const extra = key === 'cfb' ? '&groups=80' : '';
    const url = `https://site.api.espn.com/apis/site/v2/sports/${L.path}/scoreboard?dates=${ymd}${extra}&limit=300`;
    try{
      const r = await fetch(url);
      if(!r.ok) throw new Error('HTTP ' + r.status);
      per[key] = ((await r.json()).events || []).length;
    }catch(e){ errors.push(`${key}: ${e.message}`); }
  }
  return { per, errors, total: Object.values(per).reduce((a, b) => a + b, 0) };
}

async function roomsOffered(){
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if(!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  const admin = require('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  const s = await admin.firestore().doc(`slate/${DATE}`).get();
  if(!s.exists) return { exists: false, rooms: 0, built: 0 };
  const d = s.data();
  return { exists: true, rooms: (d.games || []).length, built: (d.built || []).length };
}

(async () => {
  if(TEST){
    const ok = await notify(`STATS slate alarm: TEST from ${process.env.GITHUB_ACTIONS ? 'GitHub Actions' : 'a manual run'}. If you can read this, the alarm can reach you. Nothing is wrong.`);
    process.exit(ok ? 0 : 3);
  }
  const espn = await espnCount();
  let fs;
  try{ fs = await roomsOffered(); }
  catch(e){
    console.error('could not read Firestore: ' + e.message);
    const ok = await notify(`STATS slate alarm: could not read slate/${DATE} from Firestore (${e.message}). The check itself is broken. Look at the slate-alarm workflow in aisoundz/stats.`);
    process.exit(ok ? 1 : 3);
  }
  const perTxt = Object.entries(espn.per).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  console.log(`${DATE}  ESPN games: ${espn.total} (${perTxt})  slate doc: ${fs.exists ? 'present' : 'MISSING'}  rooms: ${fs.rooms}  built: ${fs.built}`);
  if(espn.errors.length) console.log('ESPN errors (from GitHub, not the Jetson): ' + espn.errors.join('; '));

  if(espn.total === 0 && espn.errors.length === Object.keys(LEAGUES).length){
    // ESPN unreachable from GitHub too, so this is ESPN's problem, not ours. Say so once.
    const ok = await notify(`STATS slate alarm: ESPN did not answer for any league on ${DATE}, even from GitHub. Can't tell whether tonight is built. Check by hand.`);
    process.exit(ok ? 1 : 3);
  }
  if(espn.total > 0 && fs.rooms === 0){
    const why = fs.exists ? `slate/${DATE} exists but offers 0 rooms (built: ${fs.built})` : `slate/${DATE} does not exist`;
    const msg = `STATS ALARM: ESPN lists ${espn.total} game(s) today (${perTxt}) and statsgametime.com offers NO rooms. ${why}.\n\n` +
      `The 03:00 slate build on the Jetson failed or never ran. First look: ssh higherthan7, tail ~/gamenight-logs/slate.log (look for "fetch failed" or "BUILD FAILED").`;
    const ok = await notify(msg);
    console.log('ALARM: ' + why);
    process.exit(ok ? 0 : 3);
  }
  console.log('healthy: nothing to report');
})().catch(e => { console.error(e); process.exit(1); });
