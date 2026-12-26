/* =====================================================================
   WHICH GAMES GET THE DAY'S ROOMS. Pure: no network, no files.
   ---------------------------------------------------------------------
   25 Dec 2026. Christmas had eight national games from 9:00am to 7:30pm
   PT. The picker gave its four rooms to 9:00, 10:00, 11:30 and 1:30, and
   the app had nothing live all evening.

   The round robin across sports was right. The tie-break inside a sport
   was "earliest first", so on a full day every room went to the morning.

   Two rules on top of the ones pick-national.js already had:
     EVENING  if any national game tips between 5:00 and 8:30pm PT, one of
              them is seated FIRST. A broadcast network wins, then the
              game nearest 6:00pm PT, which is 9:00pm in New York.
     SPREAD   after that, a sport offers the game farthest in time from
              the rooms already seated, not its earliest one.

   Kept: one per sport before a second of any, broadcast before streamer,
   and never two rooms closer than the minimum gap.
   ================================================================== */
const BROADCAST = /^(NBC|FOX|CBS|ABC|ESPN|ESPN2|TNT|TBS|USA|USA Net|USA Network|Peacock|Paramount\+|Netflix|Prime Video|NBA TV|NFL Net|NFL Network)$/i;
const isBroadcast = (g) => (g.nets || []).some(n => BROADCAST.test(n));

/* Minutes past midnight in Los Angeles, whatever zone this box is in. */
function minutePT(d) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(d));
  const v = (t) => Number(p.find(x => x.type === t).value);
  return v('hour') * 60 + v('minute');
}
const EVENING_FROM = 17 * 60, EVENING_TO = 20 * 60 + 30, EVENING_BEST = 18 * 60;
/* Before 8:00am PT is a last resort. English soccer kicks off at 4:30 and
   7:00am here, and a morning league must not take rooms from games people
   are awake for. */
const isEarly = (g) => minutePT(g.tip) < 8 * 60;
const isEvening = (g) => { const m = minutePT(g.tip); return m >= EVENING_FROM && m <= EVENING_TO; };

/* The evening seat must not cost another sport its only room. 26 Dec 2026:
   Commanders at Vikings and Suns at Mavericks both tip at 5:00pm, and Suns at
   Mavericks was the day's only NBA game. So each evening game is tried in
   order of preference and the first one that keeps the most sports wins. */
function chooseRooms(all, opt) {
  const eves = all.filter(isEvening).sort((a, b) =>
    (Number(isBroadcast(b)) - Number(isBroadcast(a)))
    || (Math.abs(minutePT(a.tip) - EVENING_BEST) - Math.abs(minutePT(b.tip) - EVENING_BEST))
    || (a.tip - b.tip));
  let best = null, most = -1;
  for (const eve of (eves.length ? eves : [null])) {
    const day = fillDay(all, opt, eve), n = new Set(day.map(g => g.sport)).size;
    if (n > most) { most = n; best = day; }
  }
  return best;
}

function fillDay(all, opt, eve) {
  const want = opt.want, gapMs = opt.minGapMin * 60000;
  const picked = [], taken = new Set(), count = {};
  const near = (g) => picked.reduce((m, p) => Math.min(m, Math.abs(g.tip - p.tip)), Infinity);
  const seat = (g) => { picked.push(g); taken.add(g.nightId); count[g.sport] = (count[g.sport] || 0) + 1; };
  if (want < 1) return picked;

  if (eve) seat(eve);

  const bySport = {};
  all.forEach(g => { (bySport[g.sport] = bySport[g.sport] || []).push(g); });
  const first = (k) => Math.min(...bySport[k].map(g => +g.tip));
  /* Turn order, and who gets the second room when every sport has one: the
     sport with the most broadcast games people are up for. Two Premier League
     matches took two of Sunday's four rooms on an NFL Sunday without this. */
  const depth = (k) => bySport[k].filter(g => isBroadcast(g) && !isEarly(g)).length;
  const order = Object.keys(bySport).sort((a, b) => depth(b) - depth(a) || first(a) - first(b));

  while (picked.length < want) {
    /* Fewest rooms so far goes next, so the evening seat counts as its
       sport's turn instead of handing that sport an extra one. */
    let best = null;
    for (const sp of order.slice().sort((a, b) => (count[a] || 0) - (count[b] || 0) || order.indexOf(a) - order.indexOf(b))) {
      best = bySport[sp].filter(g => !taken.has(g.nightId) && near(g) >= gapMs).sort((a, b) =>
        (Number(isEarly(a)) - Number(isEarly(b)))
        || (Number(isBroadcast(b)) - Number(isBroadcast(a)))
        || (near(a) === near(b) ? 0 : near(b) - near(a))
        || (a.tip - b.tip))[0];
      if (best) break;
    }
    if (!best) break;
    seat(best);
  }
  return picked.sort((a, b) => a.tip - b.tip);
}
module.exports = { chooseRooms, isBroadcast, isEvening, minutePT };
