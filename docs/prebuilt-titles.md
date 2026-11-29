# Prebuilt titles file (sbtlTV on TV)

`.github/workflows/publish-titles.yml` builds `tmdb-titles.sqlite` for sbtlTV's TV app with sbtlTV's own loader and
publishes it as a GitHub Release. How the app uses the file, and when to bump the normalisation version: sbtlTV
`packages/data/PREBUILT-TITLES.md`.

## When it runs

After every Enrich run that finishes with success (`workflow_run`, main only), or by hand (Actions > Publish prebuilt
titles > Run workflow; the `app_ref` input overrides the repo variable for that run). Enrich reports success even after
a timeout, but it only rewrites the `.gz` exports on a complete run, so a partial run changes nothing, and the build
key below skips it.

## Jobs

1. **plan** (read-only token):
   - checks `APP_REF`;
   - makes the tag `titles-YYYY-MM-DD-HHMM` (UTC);
   - makes one build key per pinned commit: `build-key: <commit> <movies export blob> <series export blob>`;
   - stops if the newest `titles-*` release was built from exactly the same set of keys. A manual run always builds.
2. **build**, one job per pinned commit (read-only token, no git credentials left in the checkouts). Each job:
   - checks out the commit;
   - installs only `@sbtltv/data` and its dependencies (`--frozen-lockfile --ignore-scripts`);
   - runs the commit's core and data tests;
   - bundles `build-titles` and builds `tmdb-titles-v<N>.sqlite.gz` + `tmdb-titles-v<N>.json`.

   If any commit fails, nothing is published that night.
3. **publish** (the only job with a write token):
   - refuses two builds of the same normalisation version;
   - checks each version's rows against the newest release's manifest of that version (95% floor);
   - publishes every version's files in one release marked latest;
   - deletes all but the newest 7 `titles-*` releases.

Any `gh` error fails the job (`scripts/titles-gate.sh`); it is never read as "no earlier release".

## APP_REF (repo variable)

1 to 3 full sbtlTV commit ids, separated by spaces, stable first. Branches, tags, short ids, duplicates and newlines are
refused. A pin never moves by itself: a revert or force-push on a branch can't change what gets published. Moving a
pin is a deliberate step (sbtlTV release checklist):

```
gh variable set APP_REF --repo thesubtleties/sbtlTV-tmdb-cache --body "<commit> [<commit>...]"
gh variable get APP_REF --repo thesubtleties/sbtlTV-tmdb-cache
```

- **Normal times:** one pin, the latest stable sbtlTV commit (or the dev commit a TV build is being tested on, when its
  version is the same as stable's).
- **During a normalisation version bump:** two pins, the old version's commit and the new one's, so stable TVs keep
  their file while the new version is tested and rolled out. Steps: sbtlTV `packages/data/PREBUILT-TITLES.md`, "Bumping
  the version".

## Withdrawing a bad release

```
gh release delete <tag> --repo thesubtleties/sbtlTV-tmdb-cache --cleanup-tag --yes
```

`latest` then points at the previous release. TVs install whatever `latest` points at whenever it differs from what
they have, so they move back on their next sync. Then fix the cause (move the pin back, or wait for good exports) before
the next night's run, or pause by setting `APP_REF` to a value that is refused, e.g. `paused` (the run fails at plan,
nothing is published).

## Scripts and tests

- `scripts/titles-gate.sh`: `app-refs`, `same-build`, `prev-manifest`, `distinct-versions`.
- `scripts/check-titles-floor.js`: the 95% row floor.
- `node --test scripts/*.test.js`: runs both against a fake `gh`.
