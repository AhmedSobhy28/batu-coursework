#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VAULT_ENTRY="${LMS_VAULT_ENTRY:-BATU LMS (batechu.com)}"
ORIGIN="https://batechu.com"
OUT="${LMS_OUT:-/tmp/lms-data.json}"
PUBLISH=0; [ "${1:-}" = "--publish" ] && PUBLISH=1
log() { printf '  %s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[ -f "$OUT" ] && cp "$OUT" /tmp/lms-data-prev.json

log "opening the LMS"
tools cloud_browser_scheduler acquire --task-description 'Scheduled LMS data refresh' \
  --config config-b --save-cookies --url "$ORIGIN/lms/login" --json > /tmp/lms-lease.json
LEASE=$(jq -r '.lease_id // empty' /tmp/lms-lease.json)
TAB=$(jq -r '.tab_id // empty' /tmp/lms-lease.json)
[ -z "$LEASE" ] && fail "could not acquire a browser lease"
trap 'tools cloud_browser_scheduler release --lease-id "$LEASE" >/dev/null 2>&1 || true' EXIT

tools cloud_browser read-page --lease-id "$LEASE" --tab-id "$TAB" --json > /tmp/lms-page.json
if grep -q 'textbox "Password"' /tmp/lms-page.json; then
  log "signing in from the vault"
  ID_REF=$(python3 -c "import json,re;t=json.load(open('/tmp/lms-page.json'))['content'];m=re.search(r'textbox \"Academic ID\" \[ref=(n\d+)\]',t);print(m.group(1) if m else '')")
  PW_REF=$(python3 -c "import json,re;t=json.load(open('/tmp/lms-page.json'))['content'];m=re.search(r'textbox \"Password\" \[ref=(n\d+)\]',t);print(m.group(1) if m else '')")
  BTN=$(python3 -c "import json,re;t=json.load(open('/tmp/lms-page.json'))['content'];m=re.search(r'button \"Sign in\" \[ref=(n\d+)\]',t);print(m.group(1) if m else '')")
  { [ -z "$ID_REF" ] || [ -z "$PW_REF" ] || [ -z "$BTN" ]; } && fail "sign-in form changed shape"
  tools vault fill --kind login --name "$VAULT_ENTRY" --key username --lease-id "$LEASE" --field-ref "$ID_REF" --json >/dev/null
  tools vault fill --kind login --name "$VAULT_ENTRY" --key password --lease-id "$LEASE" --field-ref "$PW_REF" --json >/dev/null
  tools cloud_browser click --lease-id "$LEASE" --ref "$BTN" --json >/dev/null
  sleep 5
  tools cloud_browser navigate --lease-id "$LEASE" --tab-id "$TAB" --url "$ORIGIN/lms/dashboard" --json >/dev/null
fi
tools cloud_browser read-page --lease-id "$LEASE" --tab-id "$TAB" --format text 2>&1 | grep -q 'Sign out' || fail "not signed in to the LMS"

log "reading courses, weeks and files"
tools cloud_browser execute-js --lease-id "$LEASE" --tab-id "$TAB" --script-stdin --background --json \
  < "$HERE/scripts/scrape-lms.js" > /tmp/lms-job.json
HANDLE=$(python3 -c "import json;print((json.load(open('/tmp/lms-job.json')).get('structured') or {}).get('handle',''))")
[ -z "$HANDLE" ] && fail "the scrape did not start"
STATUS=""
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  sleep 8
  tools cloud_browser execute-js --lease-id "$LEASE" --tab-id "$TAB" --collect-handle "$HANDLE" --json > /tmp/lms-scrape.json
  STATUS=$(python3 -c "import json;print((json.load(open('/tmp/lms-scrape.json')).get('structured') or {}).get('status',''))")
  [ "$STATUS" = "done" ] && break
  [ "$STATUS" = "error" ] && fail "the scrape failed inside the page"
done
[ "$STATUS" = "done" ] || fail "the scrape did not finish in 160s"
python3 "$HERE/scripts/extract-scrape.py" || fail "the scrape returned nothing usable"

log "merging into data.json"
python3 "$HERE/scripts/merge-data.py" /tmp/lms-raw.json "$OUT"
python3 - <<'PY'
import json, os
new = json.load(open('/tmp/lms-data.json'))
if new['counts']['files'] < 50: raise SystemExit('refusing to publish: fewer than 50 files')
if os.path.exists('/tmp/lms-data-prev.json'):
    old = json.load(open('/tmp/lms-data-prev.json'))
    o = {f['id']: f for c in old['courses'] for w in c['weeks'] for f in w['files']}
    n = {f['id']: f for c in new['courses'] for w in c['weeks'] for f in w['files']}
    added = [v['title'] for k, v in n.items() if k not in o]
    removed = [v['title'] for k, v in o.items() if k not in n]
    print('  %d added, %d removed, %d total' % (len(added), len(removed), len(n)))
    for t in added[:8]: print('    + %s' % t)
else:
    print('  no previous data.json (first run)')
PY

if [ "$PUBLISH" = "1" ]; then
  REPO="${GITHUB_REPO:?set GITHUB_REPO=owner/repo}"
  OWNER="${REPO%%/*}"; NAME="${REPO##*/}"
  log "committing data.json to $REPO"
  tools cloud_browser_scheduler acquire --task-description "Daily data.json refresh for $REPO" \
    --config config-h --save-cookies --url "https://github.com/$OWNER/$NAME/upload/main" --json > /tmp/gh-lease.json
  GH=$(jq -r '.lease_id // empty' /tmp/gh-lease.json)
  GH_TAB=$(jq -r '.tab_id // empty' /tmp/gh-lease.json)
  [ -z "$GH" ] && fail "could not acquire a GitHub lease"
  trap 'tools cloud_browser_scheduler release --lease-id "$LEASE" >/dev/null 2>&1 || true; tools cloud_browser_scheduler release --lease-id "$GH" >/dev/null 2>&1 || true' EXIT
  tools cloud_browser read-page --lease-id "$GH" --tab-id "$GH_TAB" --json > /tmp/gh-page.json
  INPUT=$(python3 -c "import json,re;t=json.load(open('/tmp/gh-page.json'))['content'];m=re.search(r'button \"Choose your files\"[^\n]*\[ref=(n\d+)\]',t);print(m.group(1) if m else '')")
  [ -z "$INPUT" ] && fail "could not find the GitHub upload input"
  # GitHub stages the file under its basename, so it must be named data.json exactly
  UPLOAD=/tmp/upload/data.json
  mkdir -p /tmp/upload && cp "$OUT" "$UPLOAD"
  tools workspace put --path "$UPLOAD" >/dev/null
  tools cloud_browser upload-file --lease-id "$GH" --ref "$INPUT" --file-path "$UPLOAD" --json >/dev/null
  sleep 2
  tools cloud_browser read-page --lease-id "$GH" --tab-id "$GH_TAB" --json > /tmp/gh-page2.json
  python3 - <<'PY' || fail "upload was renamed on the page — refusing to commit a wrong filename"
import json, re, sys
t = json.load(open('/tmp/gh-page2.json'))['content']
names = re.findall(r'StaticText "([^"\n]+\.(?:json|js|css|html|md|py|sh))"', t)
if names != ['data.json']:
    sys.exit('staged names are %r, expected exactly data.json' % (names,))
print('  staged as data.json')
PY
  GO=$(python3 -c "import json,re;t=json.load(open('/tmp/gh-page2.json'))['content'];m=re.findall(r'button \"Commit changes\"[^\n]*\[ref=(n\d+)\]',t);print(m[-1] if m else '')")
  [ -z "$GO" ] && fail "no commit button on the upload page"
  tools cloud_browser click --lease-id "$GH" --ref "$GO" --json >/dev/null
  sleep 5
  tools cloud_browser read-page --lease-id "$GH" --tab-id "$GH_TAB" --format text > /tmp/gh-after.txt 2>&1
  grep -qi 'uploading files to' /tmp/gh-after.txt && fail "the commit did not go through"
  log "commit submitted"
  log "verifying what landed in the repo"
  tools web_fetch --url "https://raw.githubusercontent.com/$OWNER/$NAME/main/data.json?cb=$(date +%s)" --json > /tmp/verify.json
  python3 "$HERE/scripts/verify-commit.py" || fail "the committed data.json does not match the merged file"
fi
log "done"
