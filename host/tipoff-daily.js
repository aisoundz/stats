#!/usr/bin/env node
/* =====================================================================
   THE TIP-OFF DRAFTS ITSELF, EVERY GAME NIGHT.
   ---------------------------------------------------------------------
   31 Aug 2026. Founder: "Where's the email for today?"

   There wasn't one. Arsenal kicked off at 12:00 PM PT with ten
   subscribers who were never told. Both guards worked perfectly — at
   09:28 check-draft.js logged "NO DRAFT. 1 room(s) are on tonight's
   slate and nothing was drafted at 09:13. Nobody will be told there is a
   game", and at 09:35 and 10:45 send-tipoff-auto.js refused twice rather
   than send Saturday's. The alarm rang and nobody was reading the log.

   THE CAUSE WAS ONE CRON LINE:

       26 9 29 8 *  tipoff-ensure.js  .../tipoff-2026-08-29.html  --apply

   Day-of-month 29, month 8, pointed at a file with a date baked into its
   name. It fired once on Saturday and would not fire again this year.
   The two daily jobs around it — check-draft and tipoff-verify — only
   WATCH for a draft. Nothing on this box made one.

   So this is the recurring half, and it generates its own dated file.

   ============ WHAT IT WILL AND WILL NOT DO =========================
   build-tipoff.js says it plainly: "This file assembles; it does not
   compose." EMAIL-VOICE.md governs words and a machine that writes its
   own copy every morning drifts toward whatever was wrong last. That
   rule is kept:

     copy file exists   the approved edition is built and drafted. This
                        is the normal path and nothing about it changed.
     copy file missing  a SCHEDULE-ONLY note is drafted — the rooms, the
                        times, the channel, and a link. No headline
                        claims, no figures, no question, because nobody
                        wrote any. It says so on its face.

   The fallback is not a nice-to-have. tipoff-ensure.js already argues
   the case for its own 0-draft branch: "a missing email is the failure
   that actually costs a night." A note that says only "Arsenal at Villa
   Park, 12:00 PM PT, here is the room" is worth more than silence, and
   it cannot say anything false because it only repeats the slate.

   IT NEVER SENDS. send-tipoff-auto.js does that, later, and it does its
   own verification. This ends with exactly one draft.

       node host/tipoff-daily.js [--apply]
   ================================================================== */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { dayPlan, hhmm } = require('./tipoff-when.js');

const APPLY = process.argv.includes('--apply');
const HOME = process.env.HOME;
const LOGDIR = path.join(HOME, 'gamenight-logs');
const HOST = __dirname;
const NODE = process.execPath;

function log(m) {
  const line = new Date().toISOString() + '  ' + m;
  console.log(line);
  try { fs.appendFileSync(path.join(LOGDIR, 'tipoff-daily.log'), line + '\n'); } catch (_) {}
}

/* PT, not UTC and not the box's guess. Every date in this project is a
   fact to be checked, and a tip-off that runs on the wrong day is the
   same bug as a stale "tonight". */
function todayPT() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}
function weekdayPT() {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', weekday: 'long'
  }).format(new Date());
}

/* TIPOFF_DATE overrides the day, for testing only. A guard nobody has
   watched fire is not a guard: without this the Sunday branch and the
   empty-slate branch could only be reasoned about, never observed. It is
   never set in cron. */
const DATE = process.env.TIPOFF_DATE || todayPT();
const DAY = process.env.TIPOFF_DATE
  ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' })
      .format(new Date(process.env.TIPOFF_DATE + 'T12:00:00Z'))
  : weekdayPT();
log('=== tipoff-daily starting' + (APPLY ? ' (APPLY)' : ' (dry run)') + ' ===');
log('today (PT) = ' + DATE + ' · ' + DAY);

/* Sunday belongs to the weekly note. Same rule send-tipoff-auto.js and
   check-draft.js already keep — three jobs must not disagree about it. */
/* ============ SUNDAY IS NO LONGER SILENT =============================
   Founder, 13 Sept: "the email hasn't gone out... let the tip off run on
   Sundays."

   EMAIL-VOICE section 8 gave Sunday to the weekly note so a reader would
   never get two emails in one day. The weekly note is a cloud routine
   that DRAFTS and never sends. So the rule handed Sunday to something
   that does not post, and Sunday got nothing at all.

   Measured on 13 Sept: tip-offs sent on the 8th, 9th, 10th, 11th and
   12th. Nothing on the 13th — six rooms across three sports, the biggest
   slate of the week, and nobody was told.

   The intent survives: ONE email a day. So the stand-down is now
   conditional on the weekly note having ACTUALLY gone out this morning,
   which is a fact on disk rather than an assumption in a comment. If it
   did, the tip-off stands down exactly as before. If it did not, Sunday
   is a game night like any other. */
function weeklyWentOutToday(logdir, dateStr) {
  try {
    const path = require('path');
    return require('fs').existsSync(path.join(logdir, 'weekly-sent-' + dateStr + '.txt'));
  } catch (_) { return false; }
}
if (DAY === 'Sunday' && weeklyWentOutToday(LOGDIR, DATE)) {
  log('SKIP: Sunday, and the weekly note already went out today. One email a day.');
  process.exit(0);
}
if (DAY === 'Sunday') log('sunday', 'no weekly note went out today, so the tip-off covers the slate.');

/* ---- is there a game at all? ------------------------------------- */
const PROJECT = 'stats-gametime';
const KEY = 'AIzaSyB1g4u3L85sks1Phjz_Tim98urv1-IZBps'; // public web key, same as build-tipoff
async function slate() {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT
    + '/databases/(default)/documents/slate/' + DATE + '?key=' + KEY;
  const r = await fetch(url);
  if (!r.ok) return null;
  const d = await r.json();
  const f = (d && d.fields) || {};
  const games = ((f.games && f.games.arrayValue && f.games.arrayValue.values) || []);
  return games;
}

(async () => {
  let games = [];
  try { games = (await slate()) || []; }
  catch (e) { log('FATAL: could not read slate/' + DATE + ' — ' + e.message); process.exit(1); }

  if (!games.length) {
    log('SKIP: slate/' + DATE + ' has 0 rooms. No game night, no tip-off.');
    process.exit(0);
  }
  log('slate: ' + games.length + ' room(s) on ' + DATE);

  /* ---- WHEN — owned by host/tipoff-when.js, shared with the send ----
     This job used to be a fixed 09:13 cron. That is too late for a
     Premier League morning: twenty-one of twenty-six EPL rooms this
     product has hosted had already kicked off by 09:13, so the draft was
     being written about matches in progress or finished. It now runs
     every fifteen minutes and asks the shared owner whether the day's
     draft is due, which for an ordinary evening slate is still 10:23 →
     10:45 and for a 7:00 AM kickoff is 05:08 → 05:30.

     It also stands down once the day has actually sent. tipoff-ensure.js
     guarantees exactly one DRAFT, but a draft that has been sent is no
     longer a draft, so without this the job would mint a fresh one every
     tick for the rest of the morning. */
  const tips = games.map((v) => {
    const f = (v.mapValue || {}).fields || {};
    return (f.tipISO && f.tipISO.stringValue) || '';
  });
  const PLAN = dayPlan(tips, new Date());
  log('when: ' + PLAN.describe());
  const sentMark = LOGDIR + '/tipoff-sent-' + PLAN.day + '.txt';
  if (fs.existsSync(sentMark)) {
    log('SKIP: today\u2019s tip-off already sent (' + sentMark + '). Nothing left to draft.');
    process.exit(0);
  }
  if (!PLAN.draftDue) {
    log('SKIP: not due yet \u2014 the draft comes due at ' + hhmm(PLAN.draftPT) + ' PT.');
    process.exit(0);
  }

  /* ---- the approved edition, if a person wrote one ---------------- */
  const copyPath = path.join(LOGDIR, 'tipoff-copy-' + DATE + '.json');
  const htmlPath = path.join(LOGDIR, 'tipoff-' + DATE + '.html');
  /* Decided BEFORE the branch, because the first version of this set
     approved=false INSIDE the `if (approved)` arm — the else had already
     been skipped, so nothing was rebuilt and the log said "Rewriting it"
     anyway. A message claiming an action it did not take is worse than
     the bug it was written to fix. */
  let approved = fs.existsSync(copyPath);
  let isAuto = false;
  if (approved) {
    try { isAuto = !!JSON.parse(fs.readFileSync(copyPath, 'utf8')).autofallback; } catch (_) {}
    if (isAuto) approved = false;   // ours, not a person's
    /* A COMPOSED COPY CARRIES THE ROOM COUNT IT WAS WRITTEN FOR. If the
       rail has changed since, its "N rooms today" is now false, and
       build-tipoff.js refuses it. Compose it again from the current rail
       instead of letting the day's email die on a stale number. */
    try {
      const c = JSON.parse(fs.readFileSync(copyPath, 'utf8'));
      if (approved && c.composed && c.roomCount != null && c.roomCount !== games.length) {
        log('copy: the composed edition was written for ' + c.roomCount + ' room(s) and the'
          + ' rail now has ' + games.length + '. Composing it again.');
        approved = false;
      }
    } catch (_) {}
  }

  if (approved) {
    log('copy: found an approved edition at ' + path.basename(copyPath));
  } else {
    if (isAuto) log('copy: the file at ' + path.basename(copyPath) + ' is OUR OWN'
      + ' schedule-only fallback from an earlier run today, NOT an approved edition.'
      + ' Rebuilding it from the current slate. It still carries no stats, no question'
      + ' and no settled line, because nobody has written one.');
    /* ---- COMPOSE ONE FIRST ------------------------------------------
       The schedule-only note below is the LAST resort, not the default.
       host/compose-tipoff.js builds a real edition from the same sources
       a person uses — ESPN season leaders, a two-option question out of
       tonight's own plan, and last night's scored answer beside its real
       final — and refuses to invent any card it cannot source. If it
       produces at least one, that is the edition. If it produces none,
       we are no better off than the fallback and we take the fallback.

       Written because the founder's inbox on 14 Sept had three of these
       delivered, none opened and one in the trash: the fallback repeats
       the fixture list and claims nothing, and that is a letter you
       learn to stop opening. */
    try {
      const composed = execFileSync(NODE, [path.join(HOST, 'compose-tipoff.js'),
                                           '--date', DATE, '--apply'],
                                    { encoding: 'utf8', timeout: 180000 });
      String(composed).trim().split('\n').forEach(l => { if (l.trim()) log('  ' + l.trim()); });
      const made = JSON.parse(fs.readFileSync(copyPath, 'utf8'));
      const cards = ['stats', 'question', 'settled'].filter(k => made[k]);
      if (cards.length) {
        log('copy: COMPOSED an edition carrying ' + cards.join(', ')
          + '. Not the schedule-only fallback.');
        approved = true;
      } else {
        log('copy: the composer found nothing real to say, so the'
          + ' schedule-only note stands.');
      }
    } catch (e) {
      log('copy: could not compose (' + String((e && e.message) || e).slice(0, 120)
        + '), falling back to the slate.');
    }
  }

  if (!approved) {
    /* ---- the fallback: the slate, and nothing else ---------------- */
    if (!isAuto) log('copy: NONE for today. Writing a schedule-only note — it repeats the '
      + 'slate and claims nothing, because nobody has written an edition.');
    const n = games.length;
    const fallback = {
      date: DATE,
      when: 'Today',
      /* no signoff: build-tipoff.js then names the first start time in PT.
         This used to be the literal 'kick-off' on every sport's day. */
      subject: n === 1 ? 'One room today on Stats Gametime'
                       : n + ' rooms today on Stats Gametime',
      headline: n === 1 ? 'One room today.' : n + ' rooms today.',
      paragraphs: [
        'The times and channels are below. Your card locks when the game starts — '
        + 'six picks before it, and the watchlist you set alongside them.',
        /* NOT "no account needed to play". That was false and it went out
           unread: startLive() gates on signedInNow() -> SB.verified(),
           which requires u.email, so an anonymous visitor is sent to the
           sign-in card. PRACTICE needs no account (B14, reversed 18 Aug);
           a live room does. Free and account-free are different promises
           and only one of them is true. Caught 3 Sept while previewing the
           go-live email an hour before it sent. */
        'Free to enter, always. Practice is open to anyone — a live room asks '
        + 'you to sign in, so your points follow you from night to night.'
      ],
      buildNote: 'Assembled from tonight’s slate.'
      /* no stats, no question, no settled — nobody wrote them, so this
         note does not pretend to have them. */
    };
    /* STAMPED, SO THE NEXT RUN CANNOT MISTAKE IT FOR A PERSON'S WORK.
       Without this the fallback is written to the same path an approved
       edition uses, and fifteen minutes later this script reads it back
       and logs "found an approved edition". That is how a schedule-only
       note with no stats, no question and no settled line went out three
       times, most recently on 14 Sept with its own shape warnings
       attached: NO STATS CARD, NO GAMETIME CARD, sending anyway.
       Exactly the self-deference that cost a go-live in publish.js. */
    fallback.autofallback = true;
    fs.writeFileSync(copyPath, JSON.stringify(fallback, null, 2));
  }

  /* ---- build ------------------------------------------------------ */
  let html;
  try {
    html = execFileSync(NODE, [path.join(HOST, 'build-tipoff.js'), copyPath],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {
    log('FATAL: build-tipoff failed — ' + (e.stderr || e.message).toString().slice(0, 200));
    process.exit(1);
  }
  fs.writeFileSync(htmlPath, html);
  log('built ' + path.basename(htmlPath) + ' — ' + html.length + ' bytes'
    + (approved ? ' (approved copy)' : ' (schedule-only)'));

  /* ---- shape gate: never draft something malformed ---------------- */
  try {
    execFileSync(NODE, [path.join(HOST, 'email-shape.js'), htmlPath], { encoding: 'utf8' });
    log('shape: passes');
  } catch (e) {
    log('REFUSED: the built email fails email-shape.js. Not drafting a broken note.');
    process.exit(1);
  }

  if (!APPLY) { log('dry run — not touching MailerLite. Re-run with --apply.'); process.exit(0); }

  /* ---- exactly one draft ------------------------------------------ */
  try {
    const out = execFileSync(NODE,
      [path.join(HOST, 'tipoff-ensure.js'), htmlPath, copyPath, '--apply'],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
    out.trim().split('\n').forEach((l) => log('  ensure | ' + l.replace(/^\S+\s+/, '')));
  } catch (e) {
    log('FATAL: tipoff-ensure failed — ' + (e.stdout || e.stderr || e.message).toString().slice(0, 300));
    process.exit(1);
  }
  log('DONE. One draft for ' + DATE + '. Nothing was sent.');
})();
