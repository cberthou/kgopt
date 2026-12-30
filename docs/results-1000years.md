# Results: first 1000 Years run

Simulated in the real engine from a year 5256 save, assuming 7 Blazars and 13,000 time crystals at the reset.

    node scripts/sim-1000years.mjs <save.txt> 3 crystals=13000 blazars=7

**The challenge is done after about 1 h 50 min** (17 furnaces, all crystals spent).

| # | Breakpoint | Hours | Kittens | Science storage |
|---|---|---|---|---|
| B1 | First Hut | 0.005 | 0 | 1.9K |
| B2 | Construction and Currency | 0.08 | 10 | 45K |
| B3 | Solar Revolution | 0.89 | 89 | 504K |
| B4 | Physics | 1.07 | 119 | 711K |
| B5, B6 | Ziggurat, 51 relics, Tachyon Theory | 1.10 | 122 | 756K |
| B7, B8 | Chronoforge and furnaces | 1.11 | 122 | 757K |
| B9, B10 | Year 1000, reserves claimed | 1.82 | 152 | 1.9M |

## Where the time goes

- **B2 to B3, 49 min, is the slowest phase.** First culture for the 35 manuscripts of Theology (until 0.77 h), then gold:
  faith is full at 0.83 h, but the 500 gold only at 0.89 h.
- **Burning, 43 min,** is limited by heat.
- Science storage is not a bottleneck: libraries and academies pile up while waiting for culture.

## Burning past the heat limit

Each heat unit over the limit adds 1% to a burn's price. So burn at the limit until the crystals left can pay for all
remaining years, then burn them at once. With 17 furnaces, that last burst is 370 years for 7,144 crystals.

| Furnaces | Past the limit | Total hours | Crystals left |
|---|---|---|---|
| 5 | no | 5.83 | 11,715 |
| 8 | no | 4.07 | 11,349 |
| 14 | no | 2.73 | 9,371 |
| 18 | no | 2.32 | 5,444 |
| 16 | yes, keep 5,000 | 2.10 | 5,000 |
| 8 | yes | 2.51 | 3 |
| 14 | yes | 1.90 | 4 |
| 17 | yes | 1.82 | 5 |

The 8-furnace run under the limit is detailed in [build-path-8-furnaces.md](build-path-8-furnaces.md).

## What changes the result (16 furnaces, 1.83 h)

- **Actions per second:** 2 gives 1.83 h, 1 gives 1.85 h, 0.5 gives 1.92 h, 0.2 gives 4.79 h.
- **Random numbers:** three seeds give 1.83 to 1.85 h.
- **Blazars:** 5 or 7 gives the same time.
- **Crystals:** the save's own 4,683 (with 8 furnaces, all spent) give 3.26 h.
- **Tempus Fugit off:** 1.97 h.
- **Compendia for storage:** no difference. At Tachyon Theory the run has about 138 libraries, 105 academies and
  10 observatories. The brief's 80/60/50 was not simulated: observatories need Astronomy, which comes after the wait.
- **Tradition and amphitheatres first:** 9 min faster than without.

## Assumptions

- 10 catnip clicks per second for the first 19 seconds only.
- At most 2 button presses per second on average after that. The 1.82 h run averages 1.1, so in practice this needs a script.
  Buying the crafts for a building, or a "craft all" or "hunt all", counts one press per resource.
  A job change every 10 seconds is not counted.
- The save's 4,500 temporal flux survives the reset and is spent on Tempus Fugit.
- No trading, festivals, leader or policies other than Tradition. The strategy is hand-tuned, not proven optimal.
- The last burst takes several presses of the game's x45, x5 and x1 links, at the same price.
- Reserves come from the save as exported, before paying for two more Blazars.
