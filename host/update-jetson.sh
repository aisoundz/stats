#!/usr/bin/env bash
# =====================================================================
# BRING THE JETSON UP TO GITHUB WITHOUT LOSING WHAT ONLY IT HAS.
# ---------------------------------------------------------------------
# 25 Dec 2026. The Jetson carries edits that were never committed (NBA is
# in its league list and not in GitHub's). A plain `git pull` refuses to
# run over them, and that also stops the 03:20 schedule push.
#
#   cd ~/stats && git fetch -q origin main && \
#     git show origin/main:host/update-jetson.sh > /tmp/u.sh && bash /tmp/u.sh
#
# 1. saves a copy of the local edits, updates, puts the edits back
# 2. if they clash, puts everything back exactly as it was and stops
# 3. re-picks the coming days with host/choose-rooms.js
# 4. before 7:45pm PT on 25 Dec only: adds Nuggets at Warriors to tonight
# =====================================================================
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"
REPO="${STATS_REPO:-$HOME/stats}"; LOGDIR="$HOME/gamenight-logs"
cd "$REPO" || { echo "no $REPO on this machine. Is this HT7?"; exit 1; }
STAMP=$(date +%Y%m%d-%H%M%S); BK="$LOGDIR/before-update-$STAMP"; mkdir -p "$BK"
say(){ echo "  $*"; }

[ "$(git branch --show-current)" = "main" ] || { say "STOP: not on main. Nothing changed."; exit 1; }
[ -z "$(git ls-files -u)" ] || { say "STOP: an old merge is unfinished here. Nothing changed."; exit 1; }
OLD=$(git rev-parse HEAD); STASHES=$(git stash list | wc -l)
git diff HEAD > "$BK/local-edits.patch"
say "local edits: $(git diff HEAD --name-only | wc -l) file(s), saved to $BK"
git diff HEAD --stat | sed 's/^/    /'

undo(){
  git rebase --abort >/dev/null 2>&1
  git reset -q --hard "$OLD"
  [ "$(git stash list | wc -l)" -gt "$STASHES" ] && git stash pop -q
  say "STOP: $1. Everything is back the way it was."; exit 1
}
git pull --rebase --autostash -q origin main || undo "the update did not go through"
[ -z "$(git ls-files -u)" ] && [ "$(git stash list | wc -l)" -eq "$STASHES" ] || undo "local edits clash with GitHub"
for f in host/pick-national.js host/choose-rooms.js host/build-slate.js host/build-schedule.js host/run.js; do
  node --check "$f" || undo "$f does not parse after the update"
done
say "updated to $(git rev-parse --short HEAD), local edits kept"
grep -q "'nba'" host/pick-national.js && say "NBA is in the picker" || say "NOTE: NBA is NOT in the picker's league list"

cp "$LOGDIR"/slate-pick-*.txt "$LOGDIR"/slate-marquee-*.txt "$BK"/ 2>/dev/null
for i in $(seq 1 13); do
  D=$(TZ=America/Los_Angeles date -d "+$i day" +%F)
  if DATE="$D" node host/pick-national.js --apply --force > "$BK/pick-$D.log" 2>&1 </dev/null; then
    say "$D  $(tr '\n' ' ' < "$LOGDIR/slate-pick-$D.txt" 2>/dev/null | sed "s/slate-$D-//g")"
  else say "$D  picker failed, left as it was (see $BK/pick-$D.log)"; fi
done

T=2026-12-25; N=slate-$T-den-gs
if [ "$(TZ=America/Los_Angeles date +%F)" = "$T" ] && [ "$(TZ=America/Los_Angeles date +%H%M)" -lt 1945 ]; then
  if grep -q "	$N	" "$LOGDIR/slate-all-$T.tsv" 2>/dev/null; then
    grep -qxF "$N" "$LOGDIR/slate-pick-$T.txt"    || echo "$N" >> "$LOGDIR/slate-pick-$T.txt"
    grep -q  "$N"  "$LOGDIR/slate-marquee-$T.txt" || echo "$N" >> "$LOGDIR/slate-marquee-$T.txt"
    say "adding Nuggets at Warriors to tonight, this takes a few minutes"
    DATE=$T bash host/start-slate.sh --build > "$BK/tonight.log" 2>&1 </dev/null
    grep -E "OFFERED|FAILED|FAIL " "$BK/tonight.log" | sed 's/^/    /'
  else say "Nuggets at Warriors is not in today's build, skipped"; fi
else say "too late for tonight's game, skipped"; fi

bash host/schedule-push.sh </dev/null 2>&1 | tail -3 | sed 's/^/  /'
say "done"
