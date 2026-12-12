#!/usr/bin/env bash
# Used by GitHub Actions: runs one bot and saves its status file to the
# `data` branch (kept separate so the main branch history stays clean).
#   usage: scripts/run-bot.sh monthly|weekly|daily
set -uo pipefail

BOT="$1"
REPO_URL="${STONKS_REPO_URL:-https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git}"

# 1) Get the data branch (create it the first time)
if ! git clone --quiet --depth 1 --branch data "$REPO_URL" databranch 2>/dev/null; then
  echo "No data branch yet, creating it."
  rm -rf databranch && mkdir databranch
  git -C databranch init --quiet -b data
  git -C databranch remote add origin "$REPO_URL"
fi
mkdir -p databranch/data

# 2) Run the bot (a failed run still writes an error status we want to save)
STONKS_DATA_DIR="$PWD/databranch/data" python -m bots.run "$BOT"
STATUS=$?

# 3) Save the status file
cd databranch
git config user.name "stonks-bot"
git config user.email "stonks-bot@users.noreply.github.com"
git add data
if git diff --cached --quiet; then
  echo "Nothing changed."
  exit $STATUS
fi
git commit --quiet -m "$BOT bot update $(date -u +%Y-%m-%dT%H:%MZ)"
for attempt in 1 2 3 4 5; do
  if git push --quiet origin data; then
    echo "Saved status."
    exit $STATUS
  fi
  echo "Push failed (another bot saved at the same time). Retrying..."
  sleep $((attempt * 3 + RANDOM % 5))
  git pull --quiet --rebase origin data || true
done
echo "Could not save status after 5 tries."
exit 1
