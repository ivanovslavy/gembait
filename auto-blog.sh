#!/bin/bash
# ============================================================
# Automated blog writer for gembait.com (GEMBA IT)
# New blog method (2026-12-05): one article every 2 weeks, driven by the
# editorial calendar. The cron still fires every Monday; the script writes
# ONLY when the calendar has a planned slot in the current ISO week.
#   crontab: 0 9 * * 1  /gembait.com/auto-blog.sh >> /var/log/gembait-blog.log 2>&1
#
#   DRY_RUN=1 /gembait.com/auto-blog.sh   → calendar check only, no API call,
#                                          no build, no commit, no calendar change
#   BLOG_DAY=YYYY-MM-DD                     → check the calendar as if it were that day
# ============================================================

set -e

SITE_DIR="/gembait.com"
BLOG_DIR="$SITE_DIR/content/blog"
CALENDAR="/opt/blog-agent/briefs/gembait-calendar.json"
LOG_PREFIX="[AUTO-BLOG-IT $(date '+%Y-%m-%d %H:%M')]"
DAY="${BLOG_DAY:-$(date -I)}"

echo "$LOG_PREFIX Starting (day $DAY${DRY_RUN:+, DRY RUN})..."

# Failure alert (owner rule, 2026-07-05; confirmed 2026-12-05): ANY non-zero exit —
# auth error, crash, broken or missing calendar, no article written, failed build —
# emails alerts@ through /home/slavy/bin/blog-alert.cjs.
trap 'rc=$?; if [ "$rc" -ne 0 ]; then /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "exit=$rc; $(tail -c 900 /var/log/gembait-blog.log 2>/dev/null)" || true; fi' EXIT
cd "$SITE_DIR"

# ── 1. Calendar gate ────────────────────────────────────────────────────────
# exit 0 = slot this week · 10 = nothing planned this week · 3 = calendar broken/missing
set +e
SLOT=$(/usr/bin/node "$SITE_DIR/scripts/blog-calendar.mjs" check "$CALENDAR" "$DAY")
CAL_RC=$?
set -e
if [ "$CAL_RC" -eq 10 ]; then
  echo "$LOG_PREFIX No calendar slot this week — nothing to write."
  exit 0
elif [ "$CAL_RC" -ne 0 ]; then
  echo "$LOG_PREFIX 🔴 CALENDAR BROKEN OR MISSING ($CALENDAR, rc=$CAL_RC) — no article this week" >&2
  exit 3
fi
SLOT_DATE=$(printf '%s' "$SLOT" | /usr/bin/node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).date))')
echo "$LOG_PREFIX Calendar slot $SLOT_DATE: $SLOT"

if [ -n "$DRY_RUN" ]; then
  echo "$LOG_PREFIX DRY RUN: would run the writer for slot $SLOT_DATE, then build, mark the slot and commit. Stopping here."
  exit 0
fi

# Load FAL_KEY (and future API keys) into env for the image helper
if [ -f "$SITE_DIR/.env.blog" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$SITE_DIR/.env.blog"
  set +a
else
  echo "$LOG_PREFIX WARNING: $SITE_DIR/.env.blog missing, image generation will fail"
fi

# ── 2. Writer ───────────────────────────────────────────────────────────────
# 🔑 Since 2026-10-26 the writer runs through the Claude Agent SDK (API key only,
#    no OAuth session). The brief is /opt/blog-agent/briefs/gembait.md; the slot
#    JSON is handed over as the run's topic line, the brief says how to use it.
POSTS_BEFORE=$(/usr/bin/node -e 'console.log(require(process.argv[1]).map(p=>p.slug).join(" "))' "$BLOG_DIR/posts.json")
/usr/local/bin/blog-writer gembait "CALENDAR_SLOT $SLOT"   # as the unprivileged user blogwriter, not root (17.12.2026)
echo "$LOG_PREFIX Writer done."

# The writer must have added exactly one new post to posts.json.
NEW_SLUG=$(/usr/bin/node -e '
  const before = new Set(process.argv[2].split(" "));
  const fresh = require(process.argv[1]).filter(p => !before.has(p.slug));
  if (fresh.length !== 1) { console.error("new posts in posts.json: " + fresh.length); process.exit(1); }
  console.log(fresh[0].slug);' "$BLOG_DIR/posts.json" "$POSTS_BEFORE") || {
  echo "$LOG_PREFIX 🔴 the writer finished but posts.json does not have exactly one new post" >&2
  exit 4
}
echo "$LOG_PREFIX New post: $NEW_SLUG"

# ── 3. Build as the repo owner (sitemap, share cards + OG gate, llms-full, prerender) ──
# The build generates the share card of every page and article and runs
# scripts/check-og.mjs. Any failure → non-zero exit → set -e → the EXIT trap emails alerts@.
chown -R slavy:slavy "$SITE_DIR/dist" "$SITE_DIR/public" "$SITE_DIR/content/blog" 2>/dev/null || true
sudo -u slavy -H bash -c "cd '$SITE_DIR' && npm run build"
systemctl restart gembait
echo "$LOG_PREFIX Build + OG check OK."

# ── 4. Mark the slot published (so it is never written twice) ─────────────────
/usr/bin/node "$SITE_DIR/scripts/blog-calendar.mjs" mark "$CALENDAR" "$SLOT_DATE" "$NEW_SLUG"

# ── 5. Auto commit+push (owner rule 2026-07-05), git as the repo owner `slavy` ──
(
  cd /gembait.com || exit 0
  G() { sudo -u slavy -H git -C /gembait.com "$@"; }
  G rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
  G add content/blog public/images/blog public/sitemap.xml >/dev/null 2>&1 || true
  if ! G diff --cached --quiet; then
    if G diff --cached | grep -qiE "sk_live_[0-9A-Za-z]{16,}|api[_-]?key *=|BEGIN (RSA |EC )?PRIVATE KEY|passwd|password *="; then
      echo "[auto-blog] SECRET SUSPECT in staged diff - NOT committing" >&2
      /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "auto-commit skipped: secret suspect in staged blog diff - review manually" || true
      exit 0
    fi
    G commit -q -m "blog: $NEW_SLUG (calendar slot $SLOT_DATE)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>" || true
  fi
  G fetch -q origin main || true
  ahead=$(G rev-list --count origin/main..main 2>/dev/null || echo 0)
  [ "$ahead" -gt 0 ] || { echo "[auto-blog] nothing to push"; exit 0; }
  if G push -q origin main; then
    echo "[auto-blog] blog content committed + pushed ($ahead commit(s))"
  else
    echo "[auto-blog] git push FAILED" >&2
    /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "post $NEW_SLUG published OK but git push FAILED - push manually from /gembait.com" || true
  fi
) || true
echo "$LOG_PREFIX Done: $NEW_SLUG (slot $SLOT_DATE)."
