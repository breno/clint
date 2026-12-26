#!/usr/bin/env bash
# Keeps one issue open for as long as the agents workflow's weekly run fails:
#
#   RUN_ID=<a run's number> GH_REPO=<owner/name> [DRY_RUN=true] .github/report.sh
#
# A weekly run that failed opens the issue, or comments on it where it is open.
# One that passed comments and closes it. Any other run changes nothing. With
# DRY_RUN=true it posts nothing and prints what it would, for any run.
#
# What a run says of itself (the names of its jobs and steps) is data here: jq
# writes it into the issue as an indented block, which GitHub shows as it is.

set -euo pipefail

TITLE='The weekly run on the newest versions fails'
WORKFLOW='.github/workflows/agents.yml'

[[ "$RUN_ID" =~ ^[0-9]+$ ]] || { echo "not the number of a run: $RUN_ID" >&2; exit 1; }
link="https://github.com/$GH_REPO/actions/runs/$RUN_ID"

# Posts what is on standard input with this gh command, or only prints both.
post() {
  if [[ "${DRY_RUN:-}" == true ]]; then
    printf 'Would run: gh %s\nwith this text:\n\n' "$*"
    cat
  else
    gh "$@" --body-file -
  fi
}

run=$(gh api "repos/$GH_REPO/actions/runs/$RUN_ID")
kind=$(jq -r --arg path "$WORKFLOW" 'if .event == "schedule" and (.path | startswith($path)) then "weekly" else "other" end' <<<"$run")
conclusion=$(jq -r '.conclusion' <<<"$run")
if [[ "$kind" != weekly ]]; then
  echo "Run $RUN_ID is not a weekly run of $WORKFLOW."
  [[ "${DRY_RUN:-}" == true ]] || exit 0
fi

# Anyone can open an issue with this title, so only this workflow's own counts.
issue=$(gh api -X GET "repos/$GH_REPO/issues" -f state=open -f 'creator=github-actions[bot]' -f per_page=100 |
  jq -r --arg title "$TITLE" 'map(select(.title == $title and (has("pull_request") | not)))[0].number // empty')

case "$conclusion" in
  success)
    if [[ -z "$issue" ]]; then
      echo "Run $RUN_ID passed, and no issue is open."
      exit 0
    fi
    echo "The weekly run passes again: $link" | post issue comment "$issue"
    [[ "${DRY_RUN:-}" == true ]] || gh issue close "$issue"
    ;;
  failure | timed_out | startup_failure)
    failed=$(gh api "repos/$GH_REPO/actions/runs/$RUN_ID/jobs?per_page=100" | jq -r '
      .jobs[] | select(.conclusion != "success")
      | (.name + ": ") as $job
      | [.steps[]? | select(.conclusion == "failure") | .name] as $steps
      | (if $steps == [] then "no step failed, and the job ended as \(.conclusion)" else $steps[] end)
      | "    " + ($job + . | gsub("[[:cntrl:]]"; " "))')
    text="The weekly run on the newest version of each program failed. These are the steps that did, and the last lines of each say why:

${failed:-    none: the run ended as $conclusion}

$link"
    if [[ -n "$issue" ]]; then
      post issue comment "$issue" <<<"$text"
    else
      post issue create --title "$TITLE" <<<"$text"
    fi
    ;;
  *)
    echo "Run $RUN_ID ended as $conclusion, which says nothing of the programs."
    ;;
esac
