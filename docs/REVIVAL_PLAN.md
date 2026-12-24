# Revival plan and where it stands

Agreed 2026-12-23, status as of 2026-12-24. Start here in a new session. How the
app is released: [infra/README.md](../infra/README.md). What the code does:
[REPOSITORY_STATE.md](REPOSITORY_STATE.md).

The idea: get the daily puzzle reliable, fix what would annoy a friend, invite
about five people, and only then decide on bigger rules, art and scoring work.
There were 3 accounts on 2026-12-23. Every production release needs the owner's OK.

| Step                       | Status                                                       |
| -------------------------- | ------------------------------------------------------------ |
| 1. Get the daily back      | Done, live since 2026-12-23                                  |
| 2. Keep it running         | Live since 2026-12-24 (`3ac305a`); the checks below are open |
| 3. Worth inviting friends  | Built on `claude/worth-inviting`, tested, not released       |
| 4. Four-week trial         | Not started                                                  |
| 5. Only if the trial works | Not started                                                  |

## Open in step 2

- **See the first normal midnight publish:** the set for 2026-12-25 should have a
  `published_at` shortly after 00:00 UTC. Step 2 is done after seven days in a
  row without anyone stepping in.
- **Try one real AniList sign-in** on the new version.

Done on 2026-12-24: the Uptime Kuma alert "GuessSenpai daily puzzle" (Discord
#alerts; no test alert was sent) and a backup restored on a throwaway database.

Later:

- **Archive gap:** 2026-10-17 to 2026-12-22 (67 days) are missing. Fill them with
  `python -m app.puzzles.backfill --days <n>` in the API container once
  AnimeThemes answers again (it was returning 503 on 2026-12-24).
- **Old deployment files:** remove `infra/stack.yml`, `infra/deploy-portainer.ps1`
  and `.github/workflows/deploy-images.yml` once the new releases have held for a
  few days. The branch `claude/pull-request-tests` only changes that workflow, so
  it can go too.
- **Unused columns:** drop the four AniList login columns from `users` in a later
  release.

## 3. Worth inviting friends

- **Shorter day:** Anidle and Poster Zoomed lead and make up the daily score. The
  other games move under "More puzzles".
- **Fairer answers:** search shows one row per anime; Enter never submits a
  half-typed title; any season of the right show counts, and so does a
  character's first or last name; every game gets "I don't know".
- **Anidle:** answers come from better-known first seasons, clues unlock after 3,
  6 and 9 misses, and any win beats a loss. It stays at 20 guesses for now.
- **Streaks:** finishing any one game that day counts, and days when the site had
  no puzzle don't break a streak. Completions get their own record, so later rule
  changes can't erase them.
- **One Today page** replaces the duplicate daily page, and archive days get a
  simple page that doesn't expose answer IDs.
- **Sharing:** spoiler-free text, a link preview image, proper icons and a daily
  Discord post.
- **Phones:** fix the Anidle and Guess the Character layouts.
- **Sign-in:** guests can bring that day's results into their account.

Done when a full day has been played on a real iPhone and a real Android phone.

### Releasing step 3

1. In `stache-infra`, `stacks/inventory.yml`: the site check for `/games` expects
   `<title>Games`, but that address now redirects to `/` and the check follows no
   redirects. Replace it with `/how-to-play` containing `How to Play`, which both
   versions answer. Otherwise the check fails after a good release.
2. Merge to `main`, then `scripts/stache release guesssenpai --migrations-reviewed`.
   Migration `202612240001` adds `daily_completions` and one column, nothing else.
3. After it: finish a game signed in and see the streak, share a result, and open
   a shared link in Discord to see the preview.

Good to know:

- Streaks start from the finished games already stored, credited when the API
  starts. The old `streaks` table is no longer read.
- After a rollback to `3ac305a`, a day already published with the new rules has no
  guess limit or clues in Anidle there. Days finished meanwhile are credited when
  the new version starts again.
- The daily Discord post is off until the owner names the channel their friends
  read and a webhook for it is stored as the secret `DISCORD_DAILY_WEBHOOK_URL`
  (a new secret in `stacks/guesssenpai/stack.yml`).

## 4. Four-week trial

Invite about five friends and ask them to sign in, because guest play can't be
counted. Fix only what blocks play, and do cleanup in small releases: unused
code, outdated packages, rate limits, security headers. One piece of it: "Default
puzzle difficulty" on the account page does nothing in games with a guess limit.

- Continue if at least 3 friends play 4 or more days a week in weeks 3 and 4.
- Stop and ask why if fewer than 2 do in week 4.
- In between, fix their main complaints and run it again.

## 5. Only if the trial works

1. A small score list for friends, shown after you finish.
2. New scoring rules: equal points per round, a guess limit based on real games,
   a filter for ecchi shows. New days only, never rewriting played ones.
3. Identity: Ink & Signal with a manga-print feel, a stamp logo and an original
   senpai mascot.
4. Server-side answers, only if it opens to strangers or adds rankings.

## Working on it

- Commit as `44418373+AndruQuiroga@users.noreply.github.com`: GitHub refuses the
  private address, which would block the copy there.
- Web tests on Node 25 or newer need `NODE_OPTIONS=--no-experimental-webstorage`.
- Don't start Portainer's server: it would redeploy this app's old version.
