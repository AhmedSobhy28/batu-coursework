#!/usr/bin/env bash
#
# pull-lms.sh — refresh the site's data.json from the BATU LMS, and (optionally)
# commit it to the repository.
#
# This runs on our side, never in GitHub Actions. That is the whole point: the
# LMS password lives in the vault and is typed into the LMS login form by
# `tools vault fill`. It is never written to a file, an environment variable, a
# workflow or the repo.
#
#   ./scripts/pull-lms.sh                  # scrape + merge, leaves /tmp/lms-data.json
#   ./scripts/pull-lms.sh --publish        # …and commits it to the repo via GitHub
#
# Needs: the `tools` CLI (cloud browser + vault), python3, jq.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VAULT_ENTRY="${LMS_VAULT_ENTRY:-BATU LMS (batechu.com)}"
LMS_ORIGIN="https://batechu.com"
RAW="/tmp/lms-raw.json"
OUT="${LMS_OUT:-/tmp/lms-data.json}"
PUBLISH=0
[ "${1:-}" = "--publish" ] && PUBLISH=1

log() { printf '  %s\n' "$*"; }

# ---------------------------------------------------------------- 1. the LMS
log "opening the LMS"
tools cloud_browser_scheduler acquire \
  --task-description 'Scheduled LMS data refresh for the coursework site' \
  --config config-b --save-cookies --url "$LMS_ORIGIN/lms/login" --json > /tmp/lms-lease.json

LEASE=$(jq -r '.lease_id' /tmp/lms-lease.json)
TAB=$(jq -r '.tab_id' /tmp/lms-lease.json)
trap 'tools cloud_browser_scheduler release --lease-id "$LEASE" >/dev/null 2>&1 || true' EXIT

# ---------------------------------------------------------------- 2. sign in
tools cloud_browser read-page --lease-id "$LEASE" --tab-id "$TAB" --json > /tmp/lms-page.json

if grep -q 'Academic ID' /tmp/lms-page.json; then
  log "signing in from the vault"
  ID_REF=$(python3 - <<'PY'
import json, re
text = json.load(open('/tmp/lms-page.json'))['content']
m = re.search(r'textbox "Academic ID" \[ref=(n\d+)\]', text)
print(m.group(1) if m else '')
PY
)
  PW_REF=$(python3 - <<'PY'
import json, re
text = json.load(open('/tmp/lms-page.json'))['content']
m = re.search(r'textbox "Password" \[ref=(n\d+)\]', text)
print(m.group(1) if m else '')
PY
)
  if [ -z "$ID_REF" ] || [ -z "$PW_REF" ]; then
    echo "could not find the sign-in fields — the login page changed" >&2
    exit 1
  fi
  tools vault fill --kind login --name "$VAULT_ENTRY" --key username --lease-id "$LEASE" --field-ref "$ID_REF" --json >/dev/null
  tools vault fill --kind login --name "$VAULT_ENTRY" --key password --lease-id "$LEASE" --field-ref "$PW_REF" --json >/dev/null
  tools cloud_browser click --lease-id "$LEASE" --ref "$(python3 - <<'PY'
import json, re
text = json.load(open('/tmp/lms-page.json'))['content']
m = re.search(r'button "Sign in" \[ref=(n\d+)\]', text)
print(m.group(1) if m else '')
PY
)" --json >/dev/null
  sleep 4
  tools cloud_browser navigate --lease-id "$LEASE" --tab-id "$TAB" --url "$LMS_ORIGIN/lms/dashboard" --json >/dev/null
fi

# ---------------------------------------------------------------- 3. scrape
log "reading courses, weeks and files"
tools cloud_browser execute-js --lease-id "$LEASE" --tab-id "$TAB" \
  --script-stdin --json < "$HERE/scripts/scrape-lms.js" > /tmp/lms-scrape.json

python3 - <<'PY'
import json, sys
envelope = json.load(open('/tmp/lms-scrape.json'))
raw = (envelope.get('structured') or {}).get('result')
if not isinstance(raw, str):
    sys.exit('the scrape returned nothing usable — is the session still signed in?')
open('/tmp/lms-raw.json', 'w', encoding='utf-8').write(raw)
PY

# ---------------------------------------------------------------- 4. merge
log "merging into data.json"
python3 "$HERE/scripts/merge-data.py" "$RAW" "$OUT"

# ---------------------------------------------------------------- 5. commit
if [ "$PUBLISH" = "1" ]; then
  REPO="${GITHUB_REPO:?set GITHUB_REPO=owner/repo to publish}"
  OWNER="${REPO%%/*}"; NAME="${REPO##*/}"
  log "committing data.json to $REPO"
  tools cloud_browser_scheduler acquire \
    --task-description "Commit refreshed data.json to $REPO" \
    --config config-h --save-cookies --url "https://github.com/$OWNER/$NAME/upload/main" --json > /tmp/gh-lease.json
  GH=$(jq -r '.lease_id' /tmp/gh-lease.json)
  GH_TAB=$(jq -r '.tab_id' /tmp/gh-lease.json)

  tools cloud_browser read-page --lease-id "$GH" --tab-id "$GH_TAB" --json > /tmp/gh-page.json
  INPUT_REF=$(python3 - <<'PY'
import json, re
text = json.load(open('/tmp/gh-page.json'))['content']
m = re.search(r'button "Choose your files"[^\n]*\[ref=(n\d+)\]', text) or \
    re.search(r'input[^\n]*\[ref=(n\d+)\]', text)
print(m.group(1) if m else '')
PY
)
  tools cloud_browser upload-file --lease-id "$GH" --ref "$INPUT_REF" --file-path "$OUT" --json >/dev/null
  sleep 2
  tools cloud_browser read-page --lease-id "$GH" --tab-id "$GH_TAB" --json > /tmp/gh-page2.json
  COMMIT_REF=$(python3 - <<'PY'
import json, re
text = json.load(open('/tmp/gh-page2.json'))['content']
m = re.search(r'button "Commit changes"[^\n]*\[ref=(n\d+)\]', text)
print(m.group(1) if m else '')
PY
)
  [ -n "$COMMIT_REF" ] && tools cloud_browser click --lease-id "$GH" --ref "$COMMIT_REF" --json >/dev/null
  sleep 3
  tools cloud_browser_scheduler release --lease-id "$GH" >/dev/null || true
  log "commit submitted"
fi

log "done"
