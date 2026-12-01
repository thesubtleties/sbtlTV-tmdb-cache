# Prebuilt titles file (sbtlTV on TV)

`.github/workflows/publish-titles.yml` builds `tmdb-titles.sqlite` for sbtlTV's TV app with sbtlTV's own loader and
publishes it as a GitHub Release. Only TV builds use it; desktop builds its own. How the app uses the file, and when the
normalisation version must be bumped: sbtlTV `packages/data/PREBUILT-TITLES.md`.

## When it runs

Every 6 hours (`schedule`, 15 past), after an Enrich run that finishes with success (`workflow_run`, main only), or by
hand (`gh workflow run publish-titles.yml --repo thesubtleties/sbtlTV-tmdb-cache`, optional `-f app_ref=...`,
`-f drop_versions=...`). The schedule is what keeps `latest` fresh: GitHub does not start `workflow_run` for an Enrich
run its own token triggered (seen 2026-11-30: actor github-actions[bot], no publish run). A run with nothing new is
skipped by the build keys. TVs refuse a release 7 days old or more, so a week without a publish moves them to the local
build.
Enrich reports success even after a timeout; whatever exports it left, the build key and the row floor decide.

## Jobs

1. **plan** (read-only token):
   - checks `APP_REF`;
   - records the exports commit; every later job checks out exactly that commit;
   - makes the tag `titles-YYYY-MM-DD-HHMM` (UTC) and one build key per pin: `build-key: <commit> <movies blob> <series blob>`;
   - stops if the newest `titles-*` release (drafts ignored) was built from exactly the same set of keys. A manual run
     always builds.
2. **build**, one job per pin (read-only token, no git credentials left in the checkouts). Each job:
   - installs only `@sbtltv/data` and its dependencies (`--frozen-lockfile --ignore-scripts`);
   - runs the commit's core and data tests;
   - builds `tmdb-titles-v<N>.sqlite.gz` + `tmdb-titles-v<N>.json`.

   If any pin fails, nothing is published that night.
3. **publish** (the only job with a write token). It refuses:
   - anything but exactly one build per pin, all from this run's tag (a re-run can't ship expired or earlier files);
   - two builds of the same version;
   - leaving out a version the newest release has, unless the run names it in `drop_versions`;
   - fewer than 95% of the newest release's rows for any version.

   It then publishes every version in one release marked latest, and deletes all but the newest 7 `titles-*` releases.

Any `gh` error fails the job (`scripts/titles-gate.sh`); it is never read as "no earlier release".

## APP_REF (repo variable)

1 to 3 full sbtlTV commit ids, separated by spaces, one per normalisation version that a TV build in use needs (a
shipped TV build, plus a dev/beta TV build when its version is new). Branches, tags, short ids, duplicates, newlines
and two commits of the same version are refused. A pin never moves by itself.

```
gh variable get APP_REF --repo thesubtleties/sbtlTV-tmdb-cache     # save this before changing it
gh variable set APP_REF --repo thesubtleties/sbtlTV-tmdb-cache --body "<commit> [<commit>...]"
git -C sbtlTV show <commit>:packages/core/src/tmdb-exports.ts | grep -o 'TITLE_NORM_VERSION = [0-9]*'   # a pin's version
gh release view --repo thesubtleties/sbtlTV-tmdb-cache --json body --jq .body | grep build-key   # what the newest release was built from
```

**First time:** set `APP_REF` to a commit that has `packages/data/scripts/build-titles.ts` (the sbtlTV #219 merge
commit on dev) right when this workflow is merged, or every night fails at plan. Then run it by hand and check it (below).

**A pinned commit's change is reverted in sbtlTV:** move or drop that pin the same day. The pinned commit keeps being
built every night otherwise. To stop a version's files on purpose: drop its pin and run by hand with
`-f drop_versions=<N>`.

## After any change: check the run and the release

```
gh run watch $(gh run list --workflow publish-titles.yml --repo thesubtleties/sbtlTV-tmdb-cache --limit 1 --json databaseId --jq '.[0].databaseId') --repo thesubtleties/sbtlTV-tmdb-cache --exit-status
gh release view --repo thesubtleties/sbtlTV-tmdb-cache --json tagName,assets --jq '.tagName, .assets[].name'
curl -sfIL https://github.com/thesubtleties/sbtlTV-tmdb-cache/releases/latest/download/tmdb-titles-v<N>.json | head -1   # every version TVs need
```

Check that GitHub emails you failed Actions runs (Settings > Notifications > Actions). Watch the nightly runs while two pins are set: one failing pin stops
every version, and after 7 days without a release TVs build their tables themselves.

## A bad release went out

1. **Pause first:** `gh variable set APP_REF --repo thesubtleties/sbtlTV-tmdb-cache --body paused` (refused at plan:
   nothing more is published; the nightly run shows as failed until you unpause). Without this, the next run can
   rebuild the same bad file.
2. **Delete it:** `gh release delete <tag> --repo thesubtleties/sbtlTV-tmdb-cache --cleanup-tag --yes`. `latest` points
   at the previous release again.
3. **Fix the cause** (move the pin back, or wait for good exports), set `APP_REF` back, run by hand, check.

What TVs see: a TV that had not installed the bad file yet never gets it. A TV that did keeps it until its table is a
day old, then installs what `latest` points at. Titles it matched with the bad file stay matched (matches are not
retried yet). Pausing for more than 7 days sends TVs to building their tables themselves.

## Scripts and tests

- `scripts/titles-gate.sh`: `app-refs`, `same-build`, `prev-manifest`, `distinct-versions`, `built-set`, `kept-versions`.
- `scripts/check-titles-floor.js`: the 95% row floor.
- `node --test scripts/*.test.js`: runs both against a fake `gh`.
