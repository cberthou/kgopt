# kgopt

A purchase optimizer for [Kittens Game](https://kittensgame.com/). Paste your exported save and get a ranked list of what to buy next: buildings, science, workshop upgrades, space, religion and time structures.

## Run

Needs Node 20+ and git.

```sh
npm run setup   # fetches the game engine into vendor/
npm start       # http://127.0.0.1:8080
```

In the game: **Options → Export**, then paste the text into the page. The save stays in your browser.

## How it works

The game's own code runs in a hidden frame and loads your save, so prices and production use its real formulas. For each purchase, the optimizer applies it, compares production before and after, then reloads the save.

- **Wait**: time until you can afford it, counting your stock, crafting chains, hunts and unicorn sacrifices.
- **Payback**: price divided by the production it adds, both measured in seconds of your current production. Resource weights are under *Priorities*.
- **Best investment**: ranks by wait + payback. Items with no production effect (storage, most science) come after, soonest first.

## Time crystals

The second view answers "how close am I to burning crystals for free?":

- **Return per burn**, over a full round with a festival running: crystals you get back by trading the unobtainium and refining the alicorns that one skipped year produces, plus the free years Chrono Furnace automation adds.
- **Redmoon loop**: burning a full 50-year round lands on the same Redmoon year without using festival days. If your heat limit fits a round and burning is profitable, the view shows what repeating it earns per hour and how to do it.
- **Trading income**: crystals per hour from normal production, on average and during Redmoon with a festival.
- **What raises it**: your merchant leader, engineers on eludium, furnace automation (hidden when the loop applies, as its free years would leave Redmoon), necrocorns and every purchase that moves one of these, each measured on its own.

## Unicorns

The third view covers unicorns, tears, ivory, alicorns and necrocorns:

- **Per hour**: the game's production plus the average of its random events (rifts, alicorns, ivory meteors) and hunting.
- **Per crystal burned**: what one skipped year brings in the current season and cycle. Necrocorns do not grow during skipped years.
- **What raises it**: every purchase that moves one of these, sorted by gain for the production its price costs.

## Religion

The fourth view covers the religion tab:

- **What to buy**: every upgrade, grouped by the resource it is paid in, best gain in time crystals first. A day of play counts the extra necrocorns fed to the Leviathans.
- **Markers**: how many earn back their unobtainium within 12 hours of play.
- **Relics**: what space beacons make, how many Black Pyramids to add before sorrow storage stops you, and when the next hashrate level arrives.
- **Ivory**: what burning a full round brings, compared with hunting.
- **Faith**: whether adoring is worth it now, and how far the next transcendence tier is.

## Unlock plans

A purchase blocked by storage has a **Plan the unlock** button. It buys whatever raises that cap most cheaply until the price fits, and lists the total cost and crafts. It is a greedy search, so a cheaper combination may exist.

## Limits

- Rates are averaged over the seasons. Random events, trading, engineers and manual clicks are not counted, so trade-only resources show as having no source. The time crystal view does count trading with the Leviathans and engineers using unobtainium.
- A new kitten is assumed to work like your current average kitten.
- Upgrades that only improve crafting, price discounts or storage get no payback figure.
- Policies, pacts, metaphysics perks and resets are not evaluated.

## Test

```sh
npm install     # Playwright; run `npx playwright install chromium` once if it has no browser
npm test
```

The tests and `scripts/sim-1000years.mjs` run in Playwright's Chromium. To use an installed browser instead, set `KG_BROWSER` to a [Playwright channel](https://playwright.dev/docs/browsers), such as `chrome` or `msedge`:

```sh
KG_BROWSER=chrome npm test           # bash
$env:KG_BROWSER="chrome"; npm test   # PowerShell
```

## License note

Kittens Game has [its own license](https://github.com/nuclear-unicorn/kittensgame/blob/master/license.txt) that allows personal and educational changes but not derivative works or commercial use. This repo contains none of its code; `npm run setup` fetches it. Read that license before hosting this publicly.
