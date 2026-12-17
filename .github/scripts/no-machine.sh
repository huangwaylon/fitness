#!/usr/bin/env bash
# The shards of this run that never ran a test for want of a machine (e2e-webkit.yml, e2e-flake-hunt.yml): a job
# - cancelled with no step run ("The job was not acquired by Runner of type hosted even after multiple attempts": the
#   macOS arm64 pool's capacity, 12-17 10:00's run 50026498669 lost e2e (1) and (5) twice), or
# - failed with its Tests step still pending: the runner vanished before it ("The hosted runner lost communication with
#   the server", 12-18 07:00's 50167861064, e2e (4) in download-artifact at 45 min). A runner that ends its job marks
#   every step completed, the skipped ones too, so a setup step's own failure (Report runs) isn't this, nor a runner
#   lost during the tests (Tests in_progress: they ran, and may have starved it), which stay tier_broken / hunt_broken.
# No test ran on them: not the run's verdict. One number a line.
#   no-machine.sh <job>         the shards none of whose jobs, `<job> (n)` and its retries `<job>-again (n)`,
#                               `<job>-again-2 (n)`, ran a test: the file job's no_machine
#   no-machine.sh <job> --only  the shards whose `<job> (n)` didn't: the next retry's (`unacquired`)
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT
set -euo pipefail
gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" |
  jq -rs --arg job "$1" --arg only "${2:-}" '[.[].jobs[] | (.name | capture("^(?<j>[a-z0-9-]+) \\((?<n>[0-9]+)\\)$")) as $m
      | select($m.j == $job or ($only == "" and ($m.j == $job + "-again" or $m.j == $job + "-again-2")))
      | {n: ($m.n | tonumber), none: ((.conclusion == "cancelled" and (.steps // [] | length) == 0)
          or (.conclusion == "failure" and any(.steps // [] | .[]; .name == "Tests" and .status == "pending")))}]
    | group_by(.n) | map(select(all(.none))) | .[] | .[0].n'
