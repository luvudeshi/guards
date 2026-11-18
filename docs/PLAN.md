# Guards — build plan

Daily Art-Gallery-Problem puzzle for Reddit, built on Devvit Web 0.15.4
(scaffolded from the official `reddit/devvit-template-react`, Hono server, React client).

## Platform constraints that shape the design (from developers.reddit.com/docs, Nov 2026)

- **Inline post view is tap/click only.** No drag, no scroll hijack. So the inline
  entrypoint (`splash.html`) is a fast preview card: today's dark gallery thumbnail,
  "Guards #N · Par K", your status, and a **Play** button that calls
  `requestExpandedMode(e, 'game')`. The draggable game lives in expanded mode
  (`game.html`), which is also used as the `_direct_launch` entrypoint.
- **Score comments** must be posted by the user (`runAs: 'USER'`, `SUBMIT_COMMENT`),
  only from an explicit button, and as a **reply to a single stickied app comment**
  on the daily post. Sharing never gates anything.
- **Journeys** (`@devvit/analytics`, `permissions.journeys`) only record once the app is
  allowlisted; until then receipts say `JOURNEY_RECEIPT_DENIED_NOT_ALLOWLISTED`.
  `Journey.Start` must be an explicit user action (pressing Play), not a page view.
- Server bundle is a single CJS file; no `fs`. The puzzle bank is imported as JSON
  and only today's puzzle (never the optimal placement) is sent to the client until
  the player finishes.
- `localStorage` resets on every app version, so tutorial-seen / settings also live in Redis.
- Unpublished apps: 100 MB Redis. Keep keys compact.

## File structure

```
devvit.json                 app config: entrypoints, scheduler, menu, permissions
src/geometry/               pure TS, shared by client, server and scripts
  types.ts  vec.ts          points, epsilon helpers
  polygon.ts                area, point-in-polygon, segment intersection, validation
  visibility.ts             visibility polygon (angular sweep, ±ε rays)
  coverage.ts               sample grid + reflex-corner samples, coverage report
  *.test.ts                 node:test unit tests
src/shared/                 API types + puzzle schedule (date -> puzzle number)
src/server/                 Hono routes: /api/* (game), /internal/* (cron, menu, triggers)
  core/                     redis keys, attempts, stats, streaks, leaderboard, posts
src/client/                 splash (inline) + game (expanded) React apps, canvas renderer
scripts/
  generate-puzzles.ts       procedural galleries + exact set-cover optimum
  setcover.ts (+ test)      branch-and-bound exact solver
  data/puzzles.json         generated bank (≥60 days)
```

## Milestones

1. Geometry module + tests
2. Puzzle generator + exact optimum solver → puzzle bank
3. Playable client on one hardcoded puzzle
4. Server: Redis attempts, server-side validation, 3 lock-ins
5. Daily scheduler post + mod menu action
6. End screen: medal, ghost optimum sweep, histogram, streak, countdown, share
7. Onboarding tutorial, hints, sound, accessibility polish
8. Journeys analytics, README + submission checklist
