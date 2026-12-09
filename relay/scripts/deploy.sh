#!/bin/sh
# A Worker's deploy: the relay's (docs/ops/runbook.md#8-deploy-the-live-relay), the gym bot's (gym/README.md "Deploy")
# and the ITS bot's (its/README.md "Develop and deploy"), each `npm run deploy` in its folder (the relay's test copy:
# `npm run deploy:test`, `--env test`). Stamps the commit: /health's `sha` (the COMMIT var) and the deployment's message
# (`npx wrangler deployments list`). Production only from a clean tree at a commit on origin/main, so what runs is
# what's in the repo: the Worker's folder (wrangler.toml, MODE too) and every file it bundles of the rest
# (scripts/bundled.ts: src/index.ts's imports, followed); the test copy from anything, its sha `-dirty` when the tree is.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
sha=$(git rev-parse --short HEAD)
# (on its own line: a failure stops the deploy, set -e; word-split on purpose below: one path a line, none with a space)
files=$(node "$here/bundled.ts")
# shellcheck disable=SC2086
dirty=$(git status --porcelain -- . $files)
if [ "${1:-}" != "--env" ]; then
  if [ -n "$dirty" ]; then echo "deploy: uncommitted changes in $(git rev-parse --show-prefix) or what it bundles (commit and push first)" >&2; exit 1; fi
  if ! git merge-base --is-ancestor HEAD origin/main; then echo "deploy: $sha is not on origin/main (push first, then git fetch)" >&2; exit 1; fi
elif [ -n "$dirty" ]; then sha="$sha-dirty"; fi
exec npx wrangler deploy "$@" --var "COMMIT:$sha" --message "$sha $(git log -1 --format=%s | cut -c1-80)"
