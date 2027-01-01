# AGENTS.md

A purchase optimizer for Kittens Game; many questions here are about the user's own save. [README.md](README.md) covers running the app and tests.

## Game mechanics

Check [docs/mechanics.md](docs/mechanics.md) before searching `vendor/`: file, function, formula and traps for trading, Leviathans and necrocorns, Time Skip and heat, relics and space, prices, crafting, religion, resets, energy, challenges and offline progress. When you trace something it lacks, add it there.

The first 1000 Years run is studied in [docs/1000years/](docs/1000years/).

## Setup

A new worktree needs `npm install`, and `npm run setup` if `vendor/` is missing. If Playwright has no browser, set `KG_BROWSER` to `msedge` or `chrome`.

## Scripting the engine

The real game runs in `app/engine.html`, and `app/optimizer.js` exposes it as `window.kgcore` (`core`). `scripts/sim-1000years.mjs` is a worked example.

- Call `core.settle()` after every `core.loadSave()`; until then some storage caps still come from the previously loaded save.
- `settle()` leaves energy totals at 0, so deficit penalties are missing. Apply them with `game.resPool.update()` followed by a second `core.settle()`.
- `settle()` leaves ambassador bonuses off. `game.village.actionAmbassadors(1)` applies them; passing 0 clears them.
- Pass `game.getResCraftRatio` a resource name. A resource object silently returns the generic ratio.
- Enter a challenge through the reset, as the sim script does. Setting `challenge.active` only flips a flag.

## Keep out of the repo

- Save files and save strings.
- Engine code: its license forbids derivative works. Describe mechanics in your own words.

`vendor/kittensgame/AGENTS.md` holds the upstream project's rules for its own code. This file is the one for this repo.
