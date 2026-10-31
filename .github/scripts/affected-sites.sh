#!/usr/bin/env bash
# Decides which of the two static sites a push changed, so ci.yml deploys only those.
#
# Usage: affected-sites.sh <before commit> <pushed commit>
# Prints `dashboard=true|false` and `till=true|false`, to $GITHUB_OUTPUT when set (a job
# output in GitHub Actions), else to stdout (a local dry run).
#
# How it decides, in this order:
# 1. No usable "before" (a new branch, a force push: GitHub sends all zeros, or a commit this
#    checkout does not have): deploy BOTH. A wrong "skip" hides a change; a needless deploy
#    costs a minute.
# 2. A changed file outside every package that still shapes the output (the workflows, this
#    script, the lockfile, the workspace catalog, turbo.json, the root package.json, the Node
#    version): deploy both. Turborepo does not see these as part of a package.
# 3. Otherwise ask Turborepo: `--filter='<site>...[<before>]'` selects the site's package and
#    everything it depends on, kept only if one of their files changed since <before>. Turbo
#    reads the dependency graph from the package.json files, so a change in @mensa/i18n marks
#    both sites and a change in apps/student marks neither; nobody keeps a second list. The
#    dry run prints the selected packages as JSON; an empty list means "nothing to deploy".
set -euo pipefail

before="${1:?before commit}"
head="${2:?pushed commit}"

emit() {
  echo "dashboard=$1"
  echo "till=$2"
  echo "Deploy: dashboard=$1 till=$2 ($3)" >&2
}
out="${GITHUB_OUTPUT:-/dev/stdout}"

# 1. A before commit we can diff against?
if [[ "$before" =~ ^0+$ ]] || ! git cat-file -e "$before^{commit}" 2>/dev/null; then
  emit true true "no previous commit to compare with" >>"$out"
  exit 0
fi

# 2. Files outside the package graph that change what is built or how it is deployed.
global='^(\.github/|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|turbo\.json$|package\.json$|\.node-version$)'
if git diff --name-only "$before" "$head" | grep -Eq "$global"; then
  emit true true "a workflow, lockfile or root config file changed" >>"$out"
  exit 0
fi

# 3. The package graph, per site.
affected() {
  pnpm turbo run build --filter="$1...[$before]" --dry=json 2>/dev/null |
    jq -e --arg pkg "$1" 'any(.packages[]; . == $pkg)' >/dev/null && echo true || echo false
}
emit "$(affected @mensa/dashboard)" "$(affected @mensa/till)" "Turborepo's package graph" >>"$out"
