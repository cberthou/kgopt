# Handoff: simulate the first 1000 Years run

## Task

Simulate a first **1000 Years** challenge run in the real game engine, from the reset to claiming the reserves.
Report the game time at each breakpoint below, and say where the time goes.

Setup: `npm install && npm run setup`, then `node scripts/sim-1000years.mjs <save.txt> <game-hours>`.
Ask the user for a fresh exported save. Do not commit it.

The script already enters the challenge on a copy of the save and checks the breakpoints.
**Done:** the current handoff is [strategy-1000years.md](strategy-1000years.md); results are in [results-1000years.md](results-1000years.md).
The rest of this page is the original brief.

## Starting state (checked on a year 4351 save, run as if reset that day)

- Year 0, no kittens, no catnip, Iron Will on. Science storage is about 1,900.
- 3,467 time crystals (before refining alicorns), 0 relics, 0 void.
- Kept: Chronophysics, transcendence upgrades and tier 15, epiphany, perks, paragon (about 4,960 after the reset).
- Reserves (about 13K relics, 168 void, 10M titanium) are locked until the challenge is done.

## Breakpoints

Budgets are cumulative game hours. They are guesses to stop and report on, **not estimates**.

| # | Breakpoint | What it costs | Budget |
|---|---|---|---|
| B1 | First Hut (ends Iron Will) | catnip, wood | 0.5 h |
| B2 | Construction and Currency | see research total below | 1.5 h |
| B3 | Solar Revolution | 750 faith, 500 gold | 2.5 h |
| B4 | Physics | see research total below | 4 h |
| B5 | Ziggurat and 47 relics | 50 scaffolds, 50 megaliths, 1 blueprint, 50 crystals refined | 5 h |
| B6 | Tachyon Theory | 750K science, 25 crystals, 1 relic | 8 h |
| B7 | Chronoforge | 500K science, 10 crystals, 5 relics | 10 h |
| B8 | 5 Chrono Furnaces | 205 crystals, 41 relics | 10.5 h |
| B9 | Year 1000 | 1,000 burns, 1 crystal each | 16 h |
| B10 | Reserves claimed | nothing | 16 h |

- **Research up to Physics, mining and metal included:** about 155K science, 200 manuscripts, 35 compendia.
- **Science storage for B6:** 80 Libraries, 60 Academies and 50 Observatories give about 774K without compendia
  (about 85K wood, 43K minerals, 59K iron, 140K science, 3.9K scaffolds, 2.7K slabs).
- **Burn phase alone,** burning as soon as heat allows: 2 furnaces 10.8 h, 5 furnaces 4.7 h, 8 furnaces 3 h.
  These three are the only measured times.

## Strategy to start from

1. Huts and jobs, then Construction, Currency (Gold Ore on smelters) and Theology (priests).
2. Solar Revolution early. Praise whenever faith is full. Never adore.
3. Astronomy, Navigation, Physics, adding science buildings on the way.
4. Ziggurat, refine 50 crystals (26 relics per refine), Tachyon Theory, Chronoforge, furnaces.
5. Burn whenever heat has room for 10, from year 0. After year 1000, claim reserves.

No space and no starcharts are needed.

## Rules and traps

- **First completion adds no void or crystal surcharge** ("for each run after the first"). Heat is 10 per burn
  until completion, then 5.
- Natural years stop at 500. Burning before then still counts towards 1000.
- **Call `core.settle()` after `core.loadSave()`.** Without it, caps from the old run remain and science
  storage reads 1.17 billion.
- Setting `challenge.active = true` by hand does not apply the challenge. Go through the reset, as the script does.
- Burn through the game's button code, which charges the price and adds heat:
  `new win.classes.ui.time.ShatterTCBtnController(game).doShatterAmt({enabled: true, options: {prices: [{name: "timeCrystal", val: 1}]}}, 1)`
  after checking `game.time.heat + 10 <= game.getEffect("heatMax")`.
- The policy must model manual actions (gathering catnip, hunting, crafting). State the click rate you assume.
- Reclaim needs the challenge finished and Iron Will off: `game.challenges.reserves.addReserves()`.

## Report

- Game hours at B1 to B10, with kittens and science storage at each.
- The slowest phase and what limited it (resource, storage or manual actions).
- 5 furnaces against 8, and whether fewer science buildings plus compendia beats 80/60/50.
- Every assumption, and any breakpoint the policy never reached.

## Speed

With no policy, the script simulates one game hour in about 5 seconds. It stops after 100 seconds of real time.
