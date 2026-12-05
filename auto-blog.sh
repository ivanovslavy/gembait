#!/bin/bash
# ============================================================
# Automated blog writer for gembait.com (GEMBA IT)
# 2026 community-problem SEO strategy: one retold developer problem per week.
#   crontab: 0 9 * * 1  /gembait.com/auto-blog.sh >> /var/log/gembait-blog.log 2>&1
# ============================================================

set -e

SITE_DIR="/gembait.com"
BLOG_DIR="$SITE_DIR/content/blog"
LOG_PREFIX="[AUTO-BLOG-IT $(date '+%Y-%m-%d %H:%M')]"

echo "$LOG_PREFIX Starting..."

# Failure alert (owner-approved 2026-07-05): email Slavy if this run exits non-zero
# (auth error, crash, skipped week). Sender: /home/slavy/bin/blog-alert.cjs.
trap 'rc=$?; if [ "$rc" -ne 0 ]; then /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "exit=$rc; $(tail -c 900 /var/log/gembait-blog.log 2>/dev/null)" || true; fi' EXIT
cd "$SITE_DIR"

TOPIC_HINT="${1:-}"   # по желание: тема от оператора

# Load FAL_KEY (and future API keys) into env for the image helper
if [ -f "$SITE_DIR/.env.blog" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$SITE_DIR/.env.blog"
  set +a
else
  echo "$LOG_PREFIX WARNING: $SITE_DIR/.env.blog missing, hero-image generation will fail"
fi

# shellcheck disable=SC2016
# 🔑 От 26.10.2026 писачът върви през Claude Agent SDK, а НЕ през Claude Code.
#    Причината: SDK се удостоверява САМО с ANTHROPIC_API_KEY (няма връщане към
#    абонаментната OAuth сесия), затова харчи ПРОМОЦИОНАЛНИТЕ кредити, а не купените,
#    и отпада режимът на провал „тих OAuth logout“ от 03.08.2026.
#    Брифът живее в /opt/blog-agent/briefs/gembait.md — там се редактира, не тук.
/usr/bin/node /opt/blog-agent/run.mjs gembait "$TOPIC_HINT"
echo "$LOG_PREFIX Done."

# 2026-12-05: build HERE too, as the repo owner, whatever the writer did. The build
# generates the share card of every page and every article (scripts/generate-og-images.mjs,
# og/<lang>/blog/<slug>.jpg on the article's hero photo) and then runs the OG gate
# (scripts/check-og.mjs). A missing/shared/heavy/wrong-size card → non-zero exit →
# set -e → the EXIT trap above emails alerts@. The writer runs as root, so give its
# outputs back to slavy first, otherwise the owner's build cannot clean dist/.
chown -R slavy:slavy "$SITE_DIR/dist" "$SITE_DIR/public" "$SITE_DIR/content/blog" 2>/dev/null || true
sudo -u slavy -H bash -c "cd '$SITE_DIR' && npm run build"
systemctl restart gembait
echo "$LOG_PREFIX Build + OG check OK."

# Auto commit+push of new blog content (owner rule 2026-07-05).
# 2026-12-05: git runs as the repo owner `slavy` (this script runs from root's crontab).
# As root the block used to stop silently: /gembait.com is not a root safe.directory,
# and root has no GitHub key. The writer agent may commit by itself, so we push
# whenever main is ahead of origin/main, not only when this block made the commit.
# Push failure still emails Slavy.
(
  cd /gembait.com || exit 0
  G() { sudo -u slavy -H git -C /gembait.com "$@"; }
  G rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
  G add content/blog public/images/blog public/sitemap.xml >/dev/null 2>&1 || true
  if ! G diff --cached --quiet; then
    if G diff --cached | grep -qiE "sk_live_|api[_-]?key *=|BEGIN (RSA |EC )?PRIVATE KEY|passwd|password *="; then
      echo "[auto-blog] SECRET SUSPECT in staged diff - NOT committing" >&2
      /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "auto-commit skipped: secret suspect in staged blog diff - review manually" || true
      exit 0
    fi
    G commit -q -m "blog: weekly auto-post $(date -I)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>" || true
  fi
  G fetch -q origin main || true
  ahead=$(G rev-list --count origin/main..main 2>/dev/null || echo 0)
  [ "$ahead" -gt 0 ] || { echo "[auto-blog] nothing to push"; exit 0; }
  if G push -q origin main; then
    echo "[auto-blog] blog content committed + pushed ($ahead commit(s))"
  else
    echo "[auto-blog] git push FAILED" >&2
    /usr/bin/node /home/slavy/bin/blog-alert.cjs "gembait.com" "weekly post published OK but git push FAILED - push manually from /gembait.com" || true
  fi
) || true
