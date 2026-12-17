#!/usr/bin/env bash
# A bot's public status page → the ops inbox (ops-issue.sh): health.yml's `gym` job (gym-bot's /status), its-health.yml
# (its-bot's /health/its).
#   status-alert.sh <label> <area> <url>
# Env: SHAPE, a jq object of the fields, each held by `code` (a-z_, 40 at most, else "?") or `num` (a whole number,
# else null): the repo is public, so nothing else of the body is printed or posted. WHY_JQ, jq on that object: the
# reasons, space-separated (empty: healthy). COUNTS_JQ: its numbers, one line. UNREACHABLE: the reason when the page
# doesn't answer 200 with JSON. LOOK: where to investigate. AUTH: a bearer token (none: no header). TWICE=1: not
# answering turns the run red, and opens the issue only on the second failure in a row (ops-issue.sh --twice).
set -euo pipefail
label=$1 area=$2 url=$3
auth=()
[ -z "${AUTH:-}" ] || auth=(-H "Authorization: Bearer $AUTH")
code=$(curl -sS --max-time 30 --retry 2 --retry-all-errors --retry-delay 10 -o status.json -w '%{http_code}' \
  ${auth[@]+"${auth[@]}"} "$url") || code=000
defs='def code: if type == "string" and test("^[a-z_]{1,40}$") then . else "?" end; def num: if type == "number" then floor else null end;'
s=$(jq -c "$defs $SHAPE" status.json 2>/dev/null) || s=
rm -f status.json
case "$code" in [0-9][0-9][0-9]) ;; *) code=000 ;; esac
twice=
if [ "$code" != 200 ] || [ -z "$s" ]; then
  why=$UNREACHABLE
  counts="/${url#https://*/} answered $code"
  if [ "${TWICE:-}" = 1 ]; then
    echo "::error::$counts${LOOK:+ ($LOOK)}"
    twice=--twice
  fi
else
  echo "$s"
  why=$(echo "$s" | jq -r "$WHY_JQ")
  counts=$(echo "$s" | jq -r "$COUNTS_JQ")
fi
echo "${why:-healthy}: $counts"
WHY=$why COUNTS=$counts "$(dirname "$0")/ops-issue.sh" "$label" "$area" ${twice:+"$twice"}
[ -z "$twice" ] || exit 1
