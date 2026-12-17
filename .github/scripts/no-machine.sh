#!/usr/bin/env bash
# The shards of this run GitHub never gave a machine (e2e-webkit.yml, e2e-flake-hunt.yml `file`): every job of shard n,
# `<job> (n)` and its retries `<job>-again (n)`, `<job>-again-2 (n)`, cancelled with no step run ("The job was not
# acquired by Runner of type hosted even after multiple attempts": the macOS arm64 pool's capacity, 12-17 10:00's run
# 50026498669 lost e2e (1) and (5) twice). No test ran on them: not the tier's verdict, the file job says no_machine,
# not tier_broken / hunt_broken. One number a line.
#   no-machine.sh <job>   Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT
set -euo pipefail
gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" |
  jq -rs --arg job "$1" '[.[].jobs[] | (.name | capture("^(?<j>[a-z0-9-]+) \\((?<n>[0-9]+)\\)$")) as $m
      | select($m.j == $job or $m.j == $job + "-again" or $m.j == $job + "-again-2")
      | {n: ($m.n | tonumber), none: (.conclusion == "cancelled" and (.steps | length) == 0)}]
    | group_by(.n) | map(select(all(.none))) | .[] | .[0].n'
