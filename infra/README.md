# GuessSenpai in production

Public URL: https://guesssenpai.mustache.network.

The code's home is Stache Hub (`stache-hub:aqui/Guess-Senpai.git`); GitHub is a
copy. The live stack is `stacks/guesssenpai/stack.yml` in the `stache-infra`
repo, not the `stack.yml` here, which is left over from the time Portainer and
GitHub Actions deployed the app, as is `deploy-portainer.ps1`. Don't use either.

## Release

Merge to `main` on Stache Hub, then run `scripts/stache release guesssenpai` in
`stache-infra` from WSL. It tests, builds, deploys, checks the site and goes back
by itself if a check fails. `--plan` shows what would go out, `--rollback` returns
to the previous release.

A release with a migration (a change in `apps/api/alembic`) is different: it
needs `--migrations-reviewed` and backs the database up first. If the site check
then fails, it does **not** go back by itself. Fix it, or go back with
`--rollback --migrations-reviewed`.

## Start, migrations and rollback

The API container waits for PostgreSQL, runs Alembic, erases any AniList logins
an older release stored, empties the session cache and starts one Uvicorn
worker. An image that finds a database revision it does not know logs a warning
and starts without migrating, so a rollback can start. Images from before that
(`sha-81addaf` and older) exit instead. Keep migrations additive: drop a column
or table one release after the code stops using it.

Keep one API replica and one worker: the daily publisher runs inside it.

## Monitoring

- `/api/health/ready`: PostgreSQL and Redis answer.
- `/api/health/daily`: 503 once today's set is 30 minutes late (from 00:30 UTC).

## Archive backfill

Past days are never generated on request. To fill missing archive days, run
inside the API container:

    python -m app.puzzles.backfill --days 14

It only publishes days that have no set, from current popularity data seeded by
each date, and never replaces a published day. Failed dates retry. While
AnimeThemes is failing the command leaves days missing instead of storing them
permanently without Guess the Opening; run it again once AnimeThemes is back.
Check the log for "Giving up": the exit status does not show it. With
`--republish-legacy` it also upgrades sets stored in an older format; progress
under the old rules does not attach to an upgraded set.

## Data and backups

PostgreSQL, Redis and the stack's own dumps are local Docker volumes on
`docker-1`. The rack also backs the database up nightly and copies it,
encrypted, to Google Drive (`docs/howto/backups.md` in `stache-infra`). Dumps
hold account data: keep them private and out of Git.
