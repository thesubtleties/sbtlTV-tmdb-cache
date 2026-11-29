#!/usr/bin/env bash
# Release gates for publish-titles.yml. A gh failure (API error, auth, rate limit) fails the step: it is never read as
# "no earlier release", which would let a shrunken build through the row floor. "Previous" is always the newest
# titles-* release by creation time, read by its tag (not whatever GitHub marks latest).
#   titles-gate.sh app-ref <ref>                   the ref must be a full, pinned sbtlTV commit id
#   titles-gate.sh same-build "<build key line>"   prints same|new: was the newest titles release built from this key?
#   titles-gate.sh prev-manifest <name> <output>   downloads <name> from the newest titles release when it has it
set -euo pipefail

newest_titles_tag() {
  gh release list --repo "${GITHUB_REPOSITORY:?}" --limit 100 --json tagName,createdAt \
    --jq '[.[] | select(.tagName | startswith("titles-"))] | sort_by(.createdAt) | last | .tagName // ""'
}

case "${1:-}" in
  app-ref)
    # Never a branch or tag: those move (a revert, a force-push), so a build could change without anyone choosing it.
    if ! [[ "${2:-}" =~ ^[0-9a-f]{40}$ ]]; then
      echo "APP_REF must be a pinned sbtlTV commit (40 hex characters), got '${2:-}'" >&2
      exit 1
    fi
    ;;
  same-build)
    tag=$(newest_titles_tag)
    if [ -z "$tag" ]; then echo new; exit 0; fi
    body=$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json body --jq .body)
    if grep -qxF -- "$2" <<<"$body"; then echo same; else echo new; fi
    ;;
  prev-manifest)
    tag=$(newest_titles_tag)
    if [ -z "$tag" ]; then echo "No earlier titles release" >&2; exit 0; fi
    assets=$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets --jq '.assets[].name')
    if grep -qxF -- "$2" <<<"$assets"; then
      gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern "$2" --output "$3"
    else
      echo "$tag has no $2 (another normalisation version)" >&2
    fi
    ;;
  *)
    echo "usage: titles-gate.sh app-ref <ref> | same-build <key> | prev-manifest <name> <output>" >&2
    exit 2
    ;;
esac
