#!/usr/bin/env bash
# Release gates for publish-titles.yml. A gh failure (API error, auth, rate limit) fails the step: it is never read as
# "no earlier release", which would let a shrunken build through the row floor. "Previous" is always the newest
# titles-* release by creation time, read by its tag (not whatever GitHub marks latest).
#   titles-gate.sh app-refs "<commit> [<commit>...]"  1-3 full, pinned sbtlTV commit ids (e.g. stable + dev) -> JSON list
#   titles-gate.sh same-build "<key line>"...         prints same|new: was the newest titles release built from exactly these keys?
#   titles-gate.sh prev-manifest <name> <output>      downloads <name> from the newest titles release when it has it
#   titles-gate.sh distinct-versions <manifest>...    one build per normalisation version (asset names would collide)
#   titles-gate.sh built-set <refs JSON> <tag> <dir>  <dir> holds exactly titles-<ref>/ per pin, one manifest each, all <tag>
#   titles-gate.sh kept-versions "<drop>" <manifest>...  every version the newest release had is built again, unless
#                                                      listed in <drop> (e.g. "1"); a version is never dropped by accident
set -euo pipefail

newest_titles_tag() {
  # Drafts are left out: an upload that failed part-way is not a release anyone can download.
  gh release list --repo "${GITHUB_REPOSITORY:?}" --limit 100 --exclude-drafts --json tagName,createdAt \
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
  built-set)
    # A re-run downloads whatever artifacts the run holds: an expired pin's files are missing, a pin dropped since an
    # earlier attempt may still be there. Only the exact planned set, from this run's tag, is published.
    want=$(jq -r '.[] | "titles-" + .' <<<"$2" | sort)
    have=$(find "$4" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
    if [ "$have" != "$want" ]; then echo "built files are not one set per pinned commit (have: ${have//$'\n'/ }; want: ${want//$'\n'/ })" >&2; exit 1; fi
    while read -r folder; do
      shopt -s nullglob; manifests=("$4/$folder"/*.json); shopt -u nullglob
      if [ "${#manifests[@]}" -ne 1 ]; then echo "$folder: ${#manifests[@]} manifests, want 1" >&2; exit 1; fi
      if [ "$(jq -r .tag "${manifests[0]}")" != "$3" ]; then echo "$folder: built for another tag than $3" >&2; exit 1; fi
    done <<<"$want"
    ;;
  kept-versions)
    drop="${2:-}"
    if ! [[ "$drop" =~ ^[0-9]*(,[0-9]+)*$ ]]; then echo "versions to drop: numbers separated by commas, got '$drop'" >&2; exit 1; fi
    now=$(jq -r .normVersion "${@:3}" | sort -u)
    tag=$(newest_titles_tag)
    if [ -z "$tag" ]; then exit 0; fi
    had=$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets --jq '.assets[].name' | sed -n 's/^tmdb-titles-v\([0-9][0-9]*\)\.json$/\1/p' | sort -u)
    for v in $had; do
      if ! grep -qx "$v" <<<"$now" && ! grep -qx "$v" <<<"${drop//,/$'\n'}"; then
        echo "this build would drop normalisation version $v ($tag has it): pin a commit of v$v, or run by hand with drop_versions=$v" >&2
        exit 1
      fi
    done
    ;;
  *)
    echo "usage: titles-gate.sh app-refs <commits> | same-build <key>... | prev-manifest <name> <output> | distinct-versions <manifest>... | built-set <refs> <tag> <dir> | kept-versions <drop> <manifest>..." >&2
    exit 2
    ;;
esac
