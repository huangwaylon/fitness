#!/usr/bin/env bash
# Kalori's releases (kalori-scrape.yml; docs/food-data.md "Kalori"): the accepted one, a dated one's data, and the
# work-in-progress prerelease's assets. Env: GH_REPO, GH_TOKEN; WIP (kalori-wip[-name]) for asset-get / asset-put.
#   kalori-release.sh accepted               main's KALORI_TAG (food-data/scripts/fetch.py) on stdout; red unless it is a
#                                            published release (never a draft, a prerelease or a missing one)
#   kalori-release.sh seed <tag> <dir>       its kalori-data.tar.gz, checked against its SHA256SUMS, unpacked into <dir>
#                                            (shards/, state/, coverage.json, diff.json, run.json)
#   kalori-release.sh asset-get <dir> [name...]   the newest whole copy of each asset of $WIP named (all when none) into
#                                            <dir>, under its name: X, or X.<run>-<attempt>-<try> that a put left before
#                                            its rename. One the release has that doesn't download: red.
#   kalori-release.sh asset-put <file>...    each file onto $WIP under its name, never a moment without a whole copy, never
#                                            a clobber: uploaded under a new name (3 tries), X deleted, the new one renamed
#                                            X, the older copies deleted (a stop between leaves the new one, which
#                                            asset-get takes as the newest)
#   kalori-release.sh pin <tag>              fetch.py's KALORI_TAG set to <tag> (this checkout's)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cmd=${1:-}; shift || true

case "$cmd" in
  accepted)
    tag=$(gh api "repos/$GH_REPO/contents/food-data/scripts/fetch.py?ref=main" --jq .content | base64 -d \
      | sed -n "s/^KALORI_TAG = '\(kalori-[0-9a-z-]*\)'$/\1/p")
    ok=$(gh release view "$tag" --json isDraft,isPrerelease --jq 'if .isDraft or .isPrerelease then "no" else "yes" end' 2>/dev/null) || ok=
    [ "$ok" = yes ] || { echo "::error::main's KALORI_TAG ($tag) is not a published release (docs/ops/runbook.md \"Refresh Kalori\")" >&2; exit 1; }
    echo "$tag"
    ;;
  seed)
    tag=$1 d=$2
    mkdir -p "$d"
    gh release download "$tag" -p kalori-data.tar.gz -p SHA256SUMS -D "$d"
    (cd "$d" && sha256sum -c --ignore-missing SHA256SUMS)
    tar -xzf "$d/kalori-data.tar.gz" -C "$d"
    ;;
  asset-get)
    d=$1; shift
    mkdir -p "$d"
    gh api "repos/$GH_REPO/releases/tags/$WIP" --jq '[.assets[] | select(.state == "uploaded")
        | .base = (.name | sub("\\.[0-9]+-[0-9]+(-[0-9]+)?$"; ""))] | group_by(.base) | map(sort_by(.created_at) | last)
        | .[] | "\(.id) \(.base)"' > "$d/.assets"
    while read -r id name; do
      [ $# = 0 ] || [[ " $* " == *" $name "* ]] || continue
      [[ "$name" =~ ^[a-z0-9][a-z0-9.-]*$ ]] || { echo "::error::odd asset name $name"; exit 1; }
      gh api -H 'Accept: application/octet-stream' "repos/$GH_REPO/releases/assets/$id" > "$d/$name"
    done < "$d/.assets"
    rm -f "$d/.assets"
    ;;
  asset-put)
    for p in "$@"; do
      f=$(basename "$p")
      u=
      for i in 1 2 3; do
        u="$f.$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$i"; cp "$p" "$(dirname "$p")/$u"
        gh release upload "$WIP" "$(dirname "$p")/$u" && break
        u=; sleep $((i * 5))
      done
      [ -n "$u" ] || { echo "::error::$f did not upload"; exit 1; }
      # (X and its put copies X.<run>-<attempt>-<try> only: never another asset whose name starts with X's)
      a=$(gh api "repos/$GH_REPO/releases/tags/$WIP" --jq '.assets' | jq --arg f "$f" \
        '[.[] | select(.name == $f or ((.name | startswith($f + ".")) and (.name | ltrimstr($f + ".") | test("^[0-9]+-[0-9]+-[0-9]+$"))))]')
      new=$(echo "$a" | jq -r --arg u "$u" '.[] | select(.name == $u and .state == "uploaded") | .id')
      [ -n "$new" ] || { echo "::error::$u is not on the release"; exit 1; }
      old=$(echo "$a" | jq -r --arg f "$f" '.[] | select(.name == $f) | .id')
      [ -z "$old" ] || gh api -X DELETE "repos/$GH_REPO/releases/assets/$old"
      gh api -X PATCH "repos/$GH_REPO/releases/assets/$new" -f name="$f" --silent
      for id in $(echo "$a" | jq -r --arg u "$u" --arg f "$f" '.[] | select(.name != $u and .name != $f) | .id'); do
        gh api -X DELETE "repos/$GH_REPO/releases/assets/$id"
      done
      echo "saved $f ($(wc -c < "$p" | tr -d ' ') bytes)"
    done
    ;;
  pin)
    tag=$1 f="$root/food-data/scripts/fetch.py"
    [[ "$tag" =~ ^kalori-[0-9a-z-]+$ ]] || { echo "::error::not a Kalori tag: '$tag'"; exit 1; }
    sed -i "s/^KALORI_TAG = '[^']*'$/KALORI_TAG = '$tag'/" "$f"
    grep -qx "KALORI_TAG = '$tag'" "$f" || { echo "::error::fetch.py has no KALORI_TAG line"; exit 1; }
    ;;
  *)
    echo "usage: kalori-release.sh accepted | seed <tag> <dir> | asset-get <dir> [name...] | asset-put <file>... | pin <tag>" >&2
    exit 2
    ;;
esac
