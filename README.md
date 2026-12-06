<p align="center">
  <img src="docs/images/banner.png" alt="Guards: a clip-art museum at night, lit by security cameras" width="820">
</p>

<p align="center">
  <b>A daily geometry puzzle for Reddit.</b><br>
  One museum floor plan a day. Light every corner with as few cameras as you can.
</p>

<p align="center">
  <a href="https://developers.reddit.com/apps/guards-game">App page</a> &nbsp;|&nbsp;
  <a href="https://www.reddit.com/r/guards_game_dev/">Play on r/guards_game_dev</a> &nbsp;|&nbsp;
  <a href="docs/DEVELOPING.md">Developer guide</a>
</p>

---

Guards is the [Art Gallery Problem](https://en.wikipedia.org/wiki/Art_gallery_problem) turned
into a daily puzzle you play inside a Reddit post. Every day the whole subreddit gets the same
floor plan. You drop cameras on the floor, each one lights everything it can see, and you try to
leave no corner dark using as few cameras as possible. When you're done, the best possible answer
sweeps in as blue light and you can see how everyone else did.

Built for Reddit's Game of the Day hackathon on [Devvit Web](https://developers.reddit.com/).

## How to play

1. **Tap** the floor to place a camera. **Drag** it to move it, **tap** it again to remove it.
2. A camera sees all the way around, but not through walls. Dark floor stays striped.
3. Once the floor is 100% lit, **lock in**. You get three lock-ins a day and your fewest cameras counts.
4. **Reveal the answer** to see the optimal placement and today's results.

| Medal | Cameras |
| :---: | --- |
| 💎 | Par, the proven minimum |
| 🥇 | Par + 1 (also the best you can get after taking a hint) |
| 🥈 | Par + 2 |
| 🥉 | Any solve |

Difficulty follows the week: gentle on Monday, hardest on Saturday, a showcase plan on Sunday.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/inline-post.png" alt="The inline post card in the Reddit feed"></td>
    <td width="50%"><img src="docs/images/light-every-corner.png" alt="Placing cameras until every corner is lit"></td>
  </tr>
  <tr>
    <td>The post in the feed. Tap <b>Play</b> to open the full game.</td>
    <td>Cameras throw exact light. Striped floor is still dark.</td>
  </tr>
  <tr>
    <td><img src="docs/images/lock-in-and-reveal.png" alt="Locking in and revealing the optimal answer"></td>
    <td><img src="docs/images/how-everyone-did.png" alt="Results: histogram, streak and leaderboards"></td>
  </tr>
  <tr>
    <td>Lock in, then watch the optimal answer sweep in as blue light.</td>
    <td>Today's histogram, your streak, leaderboards and a spoiler-free share.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/a-new-gallery-every-day.png" alt="Eight different floor plans from the puzzle bank" width="820"><br>
  <sub>Eight floor plans from the bank. No two days in a week share a layout family.</sub>
</p>

## What's under the hood

**An exact visibility engine.** The light you see is the real visibility polygon from each
camera, computed by an angular sweep over every wall vertex. The same code runs in the browser
while you drag and on the server when you lock in, so coverage can't be faked. It's tested against
grazing rays, collinear corners, pillars and 12,000 random line-of-sight cross-checks.

**A par that's proven, not guessed.** Every puzzle's par comes from an exact minimum set-cover
solver (branch and bound with a lower bound on disjoint samples), run over thousands of candidate
camera spots and re-verified on the exact samples the game checks.

**Puzzles chosen for how much thinking they need.** The generator simulates how people
actually play: biggest room first, hardest nook first, then nudging cameras around. A floor plan's
*depth* is the share of those attempts that fall short of par. Each weekday has a depth target,
and the schedule keeps shape families varied across the week, so Monday is quick and Saturday makes
you stop and look.

**A real daily loop on Reddit.** A scheduled job posts each day's gallery at midnight UTC.
Redis keeps the histogram, streaks, three lock-ins per player and two leaderboards. Sharing posts a
spoiler-free result as a reply in the post's pinned results thread, and only when you tap Share.

**Made to be played on a phone.** Striped (not just dark) unlit floor, an always-visible
coverage number, 44 px touch targets, reduce-motion support, and sound off by default.

## Run it locally

You need Node 24 or newer. No Reddit account is needed to play locally.

```bash
npm install
```

```bash
npm run preview:local
```

Then open http://localhost:7474/game.html. Add `?n=12` to jump to a puzzle or `?reset=1` to start
fresh. The local preview runs the real server code against an in-memory store.

```bash
npm test
```

Uploading to a test subreddit, the moderator tools, regenerating the puzzle bank and the rest
are in the [developer guide](docs/DEVELOPING.md).

## Project layout

```
src/geometry/    polygons, visibility sweep, coverage sampling (shared by client, server, scripts)
src/client/      the inline post card and the full game (React, canvas renderer)
src/server/      Hono API on Devvit: lock-ins, histogram, streaks, leaderboards, daily posts
src/shared/      API types, share text, daily schedule
scripts/         puzzle generator, exact set-cover solver, depth metric, artwork
devvit.json      entrypoints, scheduler, mod menu, settings, permissions
```

## Built with

TypeScript, React 19, HTML canvas, Vite and Hono on
[Devvit Web](https://developers.reddit.com/docs), with Redis for game state. The geometry and the
solver are written from scratch with no runtime dependencies. Fonts are system fonts and all artwork
is generated from code.
