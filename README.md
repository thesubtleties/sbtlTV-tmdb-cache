# sbtlTV TMDB Cache

Daily cache of TMDB trending and popular lists for [sbtlTV](https://github.com/thesubtleties/sbtlTV).

## Purpose

This repository provides a fallback data source for sbtlTV users who don't have their own TMDB API key. A GitHub Action runs daily to fetch the latest trending and popular movies/TV shows from TMDB and commits them to this repo.

## Available Lists

### Movies
- `trending_day` - Trending movies (last 24 hours)
- `trending_week` - Trending movies (last 7 days)
- `popular` - Currently popular movies
- `top_rated` - Highest rated movies
- `now_playing` - Currently in theaters
- `upcoming` - Coming soon to theaters
- `genres` - Movie genre list

### TV Shows
- `trending_day` - Trending shows (last 24 hours)
- `trending_week` - Trending shows (last 7 days)
- `popular` - Currently popular shows
- `top_rated` - Highest rated shows
- `on_the_air` - Currently airing shows
- `airing_today` - Episodes airing today
- `genres` - TV genre list

## Usage

The cache file is available at:
```
https://raw.githubusercontent.com/thesubtleties/sbtlTV-tmdb-cache/main/data/tmdb-cache.json
```

## Prebuilt titles file (sbtlTV on TV)

After each successful enrich run, `publish-titles.yml` builds `tmdb-titles.sqlite` with sbtlTV's own loader
(`packages/data/scripts/build-titles.ts`, checked out at the `APP_REF` repo variable: a pinned, reviewed sbtlTV commit,
moved on purpose; default `main`). The data package's tests run at that commit before anything is published and publishes it
as a release `titles-YYYY-MM-DD-HHMM` (UTC) marked latest; the newest 7 are kept:

- `tmdb-titles-v<N>.sqlite.gz`: `<N>` is sbtlTV's `TITLE_NORM_VERSION`
- `tmdb-titles-v<N>.json`: manifest with build time, sha256 of the unpacked file, sizes and row counts

```
https://github.com/thesubtleties/sbtlTV-tmdb-cache/releases/latest/download/tmdb-titles-v<N>.json
```

A build with fewer than 95% of the previous release's rows is not published (`scripts/check-titles-floor.js`); a
build from the same sbtlTV commit and the same export files as the latest release is not republished.

## Setup (for maintainers)

1. Add `TMDB_ACCESS_TOKEN` as a repository secret (this is the "API Read Access Token" from TMDB, not the API key)
2. The GitHub Action will run daily at 6 AM UTC
3. You can also trigger it manually from the Actions tab

## License

Data sourced from [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB.

To withdraw a bad titles release: `gh release delete <tag> --cleanup-tag`. `latest` falls back to the previous one, and
TVs that installed the bad file replace it with the next good build (the app also verifies size, sha256, version and
row counts before installing anything).
