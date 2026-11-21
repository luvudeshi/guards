# Guards

A daily geometry puzzle for Reddit, built on Devvit Web. Every day the whole
community gets the same museum floor plan. Place cameras until every corner of
the floor is lit, using as few cameras as you can. It's the Art Gallery Problem,
played on a phone.

- **Tap** the floor to place a camera, **drag** to move it, **tap** it to remove it.
- Each camera sees all the way around but not through walls. Dark floor is hatched.
- Light 100% and **lock in**. You get 3 lock-ins a day; your fewest cameras counts.
- 💎 par · 🥇 par+1 · 🥈 par+2 · 🥉 solved. A hint caps the day at 🥇.
- Then the optimum sweeps in as blue light, next to today's histogram, your
  streak, and a countdown to tomorrow's gallery.

## Project layout

```
devvit.json               entrypoints, cron, mod menu, settings, permissions
src/geometry/             pure TS: polygons, visibility sweep, coverage, validation (+ tests)
src/shared/               API types, share text, daily schedule
src/server/               Hono server (Devvit Web)
  core/                   game logic (attempts, histogram, streaks, leaderboards), bank, posts
  routes/                 /api/*, /internal/{scheduler,menu,form,triggers}
  data/puzzles.json       generated puzzle bank (70 days)
src/client/               splash.html (inline post card) + game.html (expanded game)
scripts/
  generate-puzzles.ts     procedural galleries + exact optimum → puzzle bank
  depth.ts                how much thinking a gallery needs (simulated natural play)
  setcover.ts (+ test)    exact minimum set cover (branch and bound)
  shapes.ts, instance.ts  gallery families, candidate spots, set-cover instances
  preview/mock-api.ts     local backend for the browser preview
docs/PLAN.md              design notes and platform constraints
```

## Setup

Requires Node 24+.

```bash
npm install
```

```bash
npm test
```

`npm test` runs the geometry, solver and game-logic tests. `npx tsc --build` type-checks everything; `npm run lint` lints `src/`.

### Play it locally (no Reddit needed)

```bash
npm run preview:local
```

Open http://localhost:7474/game.html (expanded game) or http://localhost:7474/splash.html (inline card).
The mock backend runs the real server handlers against an in-memory store, seeded
with a fake community histogram. Query params: `?n=12` (puzzle number), `?anon=1`
(logged out), `?day=1` (shift the clock a day, for streaks), `?reset=1` (wipe state).

## Upload and playtest on Reddit

1. Log in to Devvit with your Reddit account (opens a browser):

   ```bash
   npx devvit login
   ```

2. Pick your private test subreddit (must have fewer than 200 members). Either put it
   in `devvit.json` under `"dev": { "subreddit": "your_test_sub" }` or pass it on the command line.

3. Upload a private build (this does **not** publish or submit for review):

   ```bash
   npx devvit upload
   ```

4. Start a playtest. It installs the app on the subreddit, live-reloads on save and streams logs:

   ```bash
   npx devvit playtest your_test_sub
   ```

   Open the URL it prints (it ends in `?playtest=guards-game`).

> The app name in `devvit.json` is `guards-game`. If Devvit says the name is taken,
> change `name` to something unique (3–20 chars, lowercase, digits, hyphens).

`npm run launch` would publish the app for review. **Don't run it until you mean to submit.**

### Moderator tools (subreddit ⋯ menu)

- **Guards: post today's gallery** creates today's post if it doesn't exist yet. It's idempotent.
- **Guards: post a puzzle by number** posts any puzzle from the bank (use it to seed the first week).

### Subreddit settings (Mod Tools → Apps → Guards)

- **Let players opt in to a streak flair.** Off by default. When on, players with a
  2+ day streak see "Wear streak flair" on the end screen and can opt in to set
  "📷 Guard · N-day streak". The app account needs flair permissions.
- **Playtest only: shift the game clock** by N days. It simulates later days so you can
  test the daily rollover and streaks without waiting. Keep it at 0 in production.

## The daily loop

- `scheduler.tasks.daily-post` runs at **00:00 UTC** and posts `Guards #N: <difficulty>`.
- Puzzle #1 is **2026-11-16** (a Monday); #N is N−1 days later (`src/shared/schedule.ts`).
  The bank holds 70 days (a multiple of 7, so weekday difficulty stays aligned) and repeats after that.
- Each post stores `{ n, par, difficulty, outer, holes }` as post data (no solution), so the
  inline card renders instantly. It also gets a pinned results thread made by the app.
- **Share result** posts the spoiler-free text as the player (`runAs: 'USER'`), as a reply
  to the pinned results thread. It only runs on an explicit tap and nothing is gated behind it.

### Server-side rules

- Every lock-in is re-validated on the server with the same geometry module and the
  same sample set. Clients can't fake coverage.
- 3 lock-ins per player per puzzle, enforced with an atomic Redis counter.
- Histogram of players by their best camera count, solved and players counters.
- Streaks only extend when you solve **today's** puzzle; they survive until the end of the next day.
- Leaderboards: earliest par solves today (`lb:par:N`), all-time 💎 count (`lb:dia`).
- A placement with fewer cameras than par is accepted, celebrated, and logged (`bp:N` + server log).

### Verify the full loop in your test subreddit

1. Run `npx devvit playtest your_test_sub`. On install, today's post is created automatically.
2. Seed the first week: ⋯ → *Guards: post a puzzle by number* → 1, 2, … 7.
3. Open today's post. Check the inline card, then tap **Play**. You get the tutorial on the first visit.
4. Place cameras, lock in (watch the pips go 3 → 2), lock in again with fewer, then **Reveal answer**.
5. On the end screen, check the blue sweep, the histogram with your bar, the streak and the countdown.
6. Tap **Share result**. A comment appears under the pinned results thread.
7. Set *shift the game clock* to 1, run *post today's gallery* (#N+1), solve it, and check
   the streak reads 2. Set it back to 0 afterwards.
8. Scheduler: leave the playtest running past 00:00 UTC, or check the logs for `[guards] daily post`.

## The geometry engine (`src/geometry`)

- Polygons are integer-vertex rings. They get normalized (outer CCW, pillars CW, collinear and
  duplicate vertices removed) and validated (no self-intersections, pillars inside and
  not touching).
- **Visibility polygon:** an angular sweep. For every vertex it casts three rays (at the vertex and
  ±1e-7 rad beside it) and keeps the nearest wall hit. Parallel walls are skipped so
  grazing rays are stopped by the walls meeting their endpoints. The result is star-shaped,
  so point containment is a binary search on angle plus one orientation test.
- **Coverage:** a fixed sample set: ~6,000 grid points (offset by irrational fractions so
  they never align with integer walls), plus samples just inside every corner and two
  "around the corner" samples at each reflex vertex, so tiny nooks can't slip between
  grid points. 100% means every sample is lit; the UI never rounds 99.9% up to 100.
- Dragging recomputes only the moved camera's polygon each frame. Its coverage mask is
  recounted at most every 80 ms (~0.2 ms per camera on a laptop).
- Tests cover degenerate cases: a camera collinear with a wall, a ray grazing a whole row
  of collinear reflex vertices, a camera on rays through two reflex corners, pillars,
  and 12,000 random cross-checks against an independent line-of-sight test.

## Puzzle bank (`scripts/generate-puzzles.ts`)

Regenerate it (deterministic for a given seed; about 15 minutes for 67 days on 9 worker processes):

```bash
npm run generate -- --regen 4-70 --workers 9
```

`--regen A-B` rebuilds only those days and keeps the rest of `src/server/data/puzzles.json`
(days already played keep their floor plan). Leave it out to rebuild all 70 days.

1. **Schedule.** Before anything is generated, each day gets a shape family plus two alternates.
   Every week uses seven different families, a family never lands on the same weekday two weeks
   running, and corridor families (spiral, comb, zigzag) are capped at 2, 3 and 4 days in the
   whole bank and only appear Monday to Wednesday. Because the schedule is fixed up front, days
   are independent and generate in parallel.
2. **Shapes.** Cell grids traced into integer polygons. Families: room suites with doorways,
   open halls with free-standing partition walls, H-plans, atriums with wall stubs, stepped
   terraces, rooms and corridors, L, U, alcove halls, pillar halls, cross, castle, ring, museum
   wings, the three corridor families, and XL suites, partition halls, pillar halls and room
   suites for par-5 days. Thursday and Sunday plans get some 45° chamfers.
3. **Exact optimum.** Candidate camera spots are a half-unit grid offset by a quarter unit
   (so the optimum never depends on standing exactly on a wall's extension, and a player
   can actually hit it) plus spots tucked into reflex corners. Each spot's coverage of
   the game's sample set becomes a set; `setcover.ts` solves minimum set cover exactly:
   dominated spots and implied samples are pruned, then iterative deepening DFS branches
   on the hardest-to-see sample, with a disjoint-sample lower bound. The result is
   re-verified on the exact samples the game validates against.
4. **Difficulty by weekday.** Mon Easy (par 2), Tue Easy+ (2), Wed Medium (3), Thu Medium+ (3),
   Fri Hard (4), Sat Expert (4 or 5 on alternate weeks), Sun Showcase (3–4).

### Interestingness filter

For each candidate gallery with the right par:

| Metric | Meaning | Use |
| --- | --- | --- |
| depth | Share of natural attempts that do **not** reach par (`scripts/depth.ts`): place cameras biggest-room-first or nooks-first, then drag them to nearby spots whenever that lights more floor, as players do | The main measure of how much thinking a puzzle needs. Each weekday has a target, rising from 0.3 on Monday to 0.85 on Saturday; anything 0.25 below target is rejected |
| corridor | Share of floor within about one unit of a wall | Corridor plans are solved by pattern ("one camera per bend") rather than thought. Above 0.8 they're only allowed Monday to Wednesday |
| freedom | Share of candidate spots that belong to *some* optimal placement | High means cameras can go almost anywhere. Capped per weekday |
| greedyGap | Greedy cover size minus optimum | Above 0 means the "biggest room first" instinct fails |
| nearMiss | Best coverage reachable with par − 1 cameras | High values make "can you do it with one fewer?" tantalising |

`score = 2·(1 − |depth − target|) + 0.8·(1 − freedom) + 0.3·[greedyGap > 0] + 0.4·nearMiss + 0.01·reflex corners`.
The best of the first 6 matches wins. Duplicates, more than 56 vertices (64 on par-5 days) or a floor
area outside 40–190 (240 on par-5 days) are rejected. If the scheduled family finds nothing, the
two alternates are tried.

The game always loads a day's floor plan from the server's bank. A post's own copy of the plan is
only used to draw the inline card until the server answers, so regenerating the bank never breaks
a live post. Players who already played a regenerated day keep their recorded result.

The optimum is exact over the candidate grid. A continuous placement can occasionally
beat it; the game accepts that, says so, and logs it.

## Thumbnail

`assets/thumbnail.png` (3000×2000, 3:2) is drawn with the game's own visibility engine, so every
lit area and shadow is exact. Regenerate it with:

```bash
node scripts/thumbnail.ts
```

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1500,1000 --force-device-scale-factor=2 --screenshot="$PWD/assets/thumbnail.png" "file://$PWD/assets/thumbnail.html"
```

## Analytics (Devvit Journeys)

Events are defined in `src/client/lib/analytics.ts`:

| Game event | Journeys call |
| --- | --- |
| app ready | `App.Ready` |
| puzzle_started (first committed camera placement) | `Journey.Start` |
| camera_placed | `Journey.Interaction` |
| attempt_locked | `Journey.Progress` (attempt / 3) |
| solved (cameras, medal) | `Journey.Interaction` |
| shared, streak_extended, hint_used | `Journey.Interaction` |
| finish | `Journey.End { complete, game: { win, score } }` |

Journeys are never recorded for playtest versions: the playtest log prints
`Telemetry event dropped: event was valid, but Journey telemetry is not recorded for playtest app versions`
for each event, which confirms the wiring. Uploaded (non-playtest) versions record once Reddit
allowlists the app; until then receipts say `JOURNEY_RECEIPT_DENIED_NOT_ALLOWLISTED`.

## Visual identity

A clip-art museum at night, the same look as the thumbnail:

- **Palette:** night navy `#16244D`, ink outlines `#0A1124`, plaster walls `#FFF4DC`, lamp amber `#FFB53F`/`#FFE485`,
  ember `#D9682A` for raised edges, and moon blue `#9DB8FF` only for the revealed answer.
- **Type:** the "Guards" wordmark is a baked image (`src/client/assets/wordmark.png`, made by
  `scripts/wordmark.ts`), so no font is downloaded. Everything else uses the system rounded face.
- **The board** has bold ink-outlined plaster walls with a raised lip, pillars drawn as open courtyards,
  exact amber lamplight and dome cameras. Dark floor is striped.
- **Controls** are ink-outlined and sit flat. Only the main action (Lock in, Reveal, Share, Play) is raised,
  with the same ember edge as the wordmark.
- The camera tray shows the cameras you've placed against dashed par slots. Cameras over par get an ember rim.

## Accessibility and feel

- Dark floor is **striped** (a pattern, not just a color) and pulses gently.
  Lit floor is solid. Coverage is also shown as a number.
- Reduce motion: follows the OS setting, or toggle it in ⋯. It stops the hatch pulse,
  the bloom and the sweep animation.
- Sound is **off by default**. When it's on, you get a soft click when placing, a warm chord at
  100% and a rising arpeggio on lock-in. Audio is suspended when the post scrolls away.
- Touch targets are at least 44 px, and the camera hit radius is 24 px.
- The inline post is tap-only (no drag, no scroll capture). Dragging happens in expanded mode.

## Hackathon submission checklist

- [x] `npx devvit upload` succeeds; the app is private and installed on the test subreddit
- [ ] Full daily loop verified (see above), including scheduler logs
- [x] App icon (1024×1024 PNG) added to `devvit.json` → `marketingAssets.icon`
- [x] Journeys wiring verified in playtest logs (events valid; playtest versions are never recorded)
- [ ] Journeys allowlisting requested
- [ ] Public demo post: a post in the demo subreddit that explains itself (the inline card
      says what to do; the first visit plays the tutorial)
- [ ] App listing link (developers.reddit.com/apps/guards-game) in the Devpost submission
- [ ] Short video or GIF: place cameras, hit 100%, lock in, blue sweep, share
- [ ] Only then, if you choose: `npm run launch` to submit for review
