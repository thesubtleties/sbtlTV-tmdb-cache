#!/usr/bin/env bash
# Release gates for publish-titles.yml. A gh failure (API error, auth, rate limit) fails the step: it is never read as
# "no earlier release", which would let a shrunken build through the row floor.
#   titles-gate.sh same-build "<build key line>"   prints same|new: was the latest titles release built from this key?
#   titles-gate.sh prev-manifest <name> <output>   downloads <name> from the latest release when it has it
set -euo pipefail
repo="${GITHUB_REPOSITORY:?}"

titles_count() {
  gh release list --repo "$repo" --limit 100 --json tagName --jq '[.[] | select(.tagName | startswith("titles-"))] | length'
}

case "${1:-}" in
  same-build)
    count=$(titles_count)
    if [ "$count" -eq 0 ]; then echo new; exit 0; fi
    body=$(gh release view --repo "$repo" --json body --jq .body)
    if grep -qxF -- "$2" <<<"$body"; then echo same; else echo new; fi
    ;;
  prev-manifest)
    count=$(titles_count)
    if [ "$count" -eq 0 ]; then echo "No earlier titles release" >&2; exit 0; fi
    assets=$(gh release view --repo "$repo" --json assets --jq '.assets[].name')
    if grep -qxF -- "$2" <<<"$assets"; then
      gh release download --repo "$repo" --pattern "$2" --output "$3"
    else
      echo "The latest release has no $2 (another normalisation version)" >&2
    fi
    ;;
  *)
    echo "usage: titles-gate.sh same-build <key> | prev-manifest <name> <output>" >&2
    exit 2
    ;;
esac
