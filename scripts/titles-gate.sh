#!/usr/bin/env bash
# Release gates for publish-titles.yml. A gh failure (API error, auth, rate limit) fails the step: it is never read as
# "no earlier release", which would let a shrunken build through the row floor. "Previous" is always the newest
# titles-* release by creation time, read by its tag (not whatever GitHub marks latest).
#   titles-gate.sh app-refs "<commit> [<commit>...]"  1-3 full, pinned sbtlTV commit ids (e.g. stable + dev) -> JSON list
#   titles-gate.sh same-build "<key line>"...         prints same|new: was the newest titles release built from exactly these keys?
#   titles-gate.sh prev-manifest <name> <output>      downloads <name> from the newest titles release when it has it
#   titles-gate.sh distinct-versions <manifest>...    one build per normalisation version (asset names would collide)
set -euo pipefail

newest_titles_tag() {
  gh release list --repo "${GITHUB_REPOSITORY:?}" --limit 100 --json tagName,createdAt \
    --jq '[.[] | select(.tagName | startswith("titles-"))] | sort_by(.createdAt) | last | .tagName // ""'
}

case "${1:-}" in
  app-refs)
    # Never a branch or tag: those move (a revert, a force-push), so a build could change without anyone choosing it.
    # Several commits let a stable and a dev normalisation version be published side by side.
    raw="${2:-}"
    if [[ "$raw" == *$'\n'* ]]; then echo "APP_REF: one line of commit ids, got a newline" >&2; exit 1; fi
    read -r -a refs <<<"${raw//,/ }"
    if [ "${#refs[@]}" -lt 1 ] || [ "${#refs[@]}" -gt 3 ]; then echo "APP_REF: 1 to 3 pinned sbtlTV commits, got ${#refs[@]}" >&2; exit 1; fi
    for r in "${refs[@]}"; do
      if ! [[ "$r" =~ ^[0-9a-f]{40}$ ]]; then echo "APP_REF: '$r' is not a pinned sbtlTV commit (40 hex characters)" >&2; exit 1; fi
    done
    if [ "$(printf '%s\n' "${refs[@]}" | sort -u | wc -l)" -ne "${#refs[@]}" ]; then echo "APP_REF: the same commit twice" >&2; exit 1; fi
    printf '%s\n' "${refs[@]}" | jq -R . | jq -cs .
    ;;
  same-build)
    tag=$(newest_titles_tag)
    if [ -z "$tag" ]; then echo new; exit 0; fi
    body=$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json body --jq .body | tr -d '\r')
    had=$(grep -x 'build-key: .*' <<<"$body" | sort -u || true)
    want=$(printf '%s\n' "${@:2}" | sort -u)
    if [ "$had" = "$want" ]; then echo same; else echo new; fi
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
  distinct-versions)
    if [ "$#" -lt 2 ]; then echo "no manifests" >&2; exit 1; fi
    dup=$(jq -r .normVersion "${@:2}" | sort | uniq -d | head -n 1)
    if [ -n "$dup" ]; then echo "more than one build of normalisation version $dup" >&2; exit 1; fi
    ;;
  *)
    echo "usage: titles-gate.sh app-refs <commits> | same-build <key>... | prev-manifest <name> <output> | distinct-versions <manifest>..." >&2
    exit 2
    ;;
esac
