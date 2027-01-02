# Engine mechanics map

Check here before searching the engine. Paths are relative to `vendor/kittensgame/` at the commit pinned in `scripts/setup.mjs`.

When you trace something that is missing here, or find an entry wrong, update it: your own words, no engine code, no figures from anyone's save.

Notation: `LDR` is `game.getLimitedDR(value, limit)`, diminishing towards a limit. `UDR(x, s)` is `game.getUnlimitedDR`: `(sqrt(1 + 8x/s) - 1) / 2`. A day is 10 ticks (2 s), a year 400 days.

## Trading and embassies

`js/diplomacy.js`: `races` (data), `tradeImpl`, `getResourceTradeChance`, `getTradeVolume`, `getFinalStanding`, `EmbassyButtonController.getPrices`.

- One trade costs 50 catpower and 15 gold (minus discounts) plus the race's `buys` resource times trade volume. Trade volume is `(1 + tradeVolume effect) * (1 + ambassador bonus)` and scales both what is paid and what is received.
- A `sells` entry is received when its roll passes: `value * (1 + tradeRatio + merchant leader + policies + Pacifism bonus) * (1 + 0.02 * energy) * (1 + season modifier) * volume`, with a random spread of `width`.
- Chance: `(chance + ambassador bonus) * (1 + LDR(embassies * 0.01, 0.75 + ambassador bonus))`. It also needs `embassies >= minLevel`. A negative base chance is reachable only through ambassadors. Iron Will uses 0.0025 per embassy.
- Spice: chance `(0.35 + bonus) * (1 + embassies * 0.01)`; above 100% it multiplies the amount. Blueprint: 10% plus bonuses, unaffected by embassies.
- Standing: a negative one fails that share of trades, a positive one gives that share 25% more.
- Embassy price: culture base `* 1.15^level`, less `embassyCostReduction`. During Pacifism it is priced one level higher. Embassies need Writing.
- Shark policies (`js/science.js`, `sharkRelations*`) need the Diplomacy perk and 20 shark embassies, and exclude each other. Scribes (`updateSharkScribes`) raises parchment and manuscript chance and amount as the run ages, along with the iron price.
- Ambassadors (`js/village.js`, job `ambassador`, `getJobLimit`, `actionAmbassadors`): needs the perk. Slots: one per unlocked race (Leviathans only once fed), plus one per 30 embassies with Treaties. They eat culture and spice every tick, more per head above 5, and their bonuses shrink when stock runs short.
- The app calls `settle()` without running ambassadors, so its trade figures leave their bonuses out.

## Leviathans and necrocorns

`js/diplomacy.js`: `unlockElders`, `feedElders`, `getMarkerCap`, `onNewDay`. `js/religion.js`: `getCorruptionEffects`, `update`, `fastforward`, `corruptNecrocorns`. `js/calendar.js`: `onNewYear`.

**Visits**
- Rolled at every new year, natural or burned, once another race is known and a Black Pyramid exists: `3.5% * pyramids * (1 + 0.1 * markers)`. Visits do not stack.
- A visit lasts `5 + floor(energy)` years. The first successful trade cuts the rest to at most 1 year + `floor(energy)` seasons.
- The timer runs on natural days only: burned years and offline time leave it untouched.

**Trades**: 5,000 unobtainium (times volume), no embassies. Base chance and amount: time crystal 98% / 0.25, starchart 50% / 250, sorrow 15% / 1, relic 5% / 1; temporal flux and tears need ambassadors.

**Energy**
- Each point adds 2% to Leviathan trade yields. Cap: `floor((5 * markers + 5) * (1 + leviathansEnergyModifier))`. Reset to 0 by a reset.
- Feeding one necrocorn gives `1 + feedEldersEfficiencyRatio` energy.
- Trap: `feedElders` with less than one whole necrocorn sends the Leviathans away and wipes the fraction.

**Necrocorn growth**, per tick, only while alicorns are held:
- `0.000001 * markers * (1 + Black Sky reward)`,
- times `0.25 * (1 + corruptionBoostRatio)` once a necrocorn is held (more than 1 under Feeding Frenzy),
- times `1 + sqrt(sorrow * blsCorruptionRatio)` (Black Radiance),
- times the Feeding Frenzy interference bonus.
- At 1.0, one alicorn turns into a necrocorn; one alicorn is always left.
- Burned years add none. Offline time does.

## Time Skip (shatter) and heat

`js/time.js`: `ShatterTCBtnController` (`getPricesMultiple`, `doShatterAmt`, `doShatter`), `TimeManager.shatter`, `update`, `chronoforgeUpgrades`.

- The controller charges the price and adds heat; `time.shatter` only skips the years. A script must burn through `doShatterAmt`.
- Price: 1 time crystal per year, +1% per unit of heat over `heatMax`, +1% per 1,000 years past year 40,000 (delayed by Temporal Impedance), times `1 + shatterCostReduction + shatterCostIncreaseChallenge`.
- Heat: 10 per year; 5 once 1000 Years has ever been completed. Completion also sends a few percent (`heatCompression`) straight to the furnace.
- Limit 100, plus 100 per Chrono Furnace (more with Time Boilers). Cooling 0.01 per tick, plus 0.02 per furnace. 5 ticks per second.
- Cooled heat piles up in the furnace (times `1 + heatEfficiency`). With automation on, each 100 skips a year that costs no crystal and makes no heat, up to 5 per tick (more with Temporal Press fast mode); Controlled Delay adds pauses.
- A furnace costs 25 time crystals and 5 relics, both x1.25 per furnace.

**What a burned year gives** (needs `shatterTCGain`, from Resource Retrieval at 1% per level, times `1 + rrRatio` from Blazar):
- that share of a year of current per-tick production; anything over storage is lost;
- engineer crafts if Chrono Engineers is researched, consuming inputs (eludium eats the unobtainium);
- the first year of a burn covers only the rest of the current year.

**Every burned year also runs** the new-year hooks: antimatter from Sunlifters (only without an energy deficit), temporal flux, millennium paragon, the Leviathan roll, calendar cycle, AI apocalypse; space routes advance.

**No days pass**, so: no beacon relics, necrocorn growth, pact upkeep, festival days or Leviathan timer.

## Relics and space

`js/space.js`: `spaceBeacon`, `entangler`, `moonBase`, `hrHarvester`, `sunlifter`. `js/religion.js`: refine buttons. `js/buildings.js`: `aiCore`. `js/calendar.js`: `cycles`.

- Relic sources: space beacons (daily, with Relic Station), refining 25 time crystals into `1 + relicRefineRatio * Black Pyramid` relics (`relicRefineRatio` is 1 per Black Nexus), Leviathan trades.
- Per beacon per day: `beaconRelicsPerDay * (1 + 0.1 * relicRefineRatio * pyramids) * (1 + 0.25 * hashrate level)`, scaled down by `antimatter cap / 5000` while that cap is under 5,000.
- Hashrate level: `floor(log base 1.6 of (hashrates / 1000))`.
- AI cores make `0.02 * (1 + aiCoreProductivness)` gflops per tick each. Each Entanglement Station turns up to 0.1 gflops per tick into hashrates (x0.5 in Redmoon, x2 in Charon). Cores beyond `5 * stations / (1 + productivity)` (before cycle effects) only raise stored gflops.
- AI level is `round(ln(stored gflops))`. Above 14 without Transkittenism, each new year destroys `level - 14` percent of destructible resources. Cores cannot be sold from level 15.
- AI core energy draw grows with the count: each uses `(3 * on + 5) / 4`.
- AI Bases makes every Moon Base storage bonus grow 10% per AI core.
- Sunforge: storage only, 1% each on base metals (titanium, gold and uranium included) and on unobtainium. It uses no energy.
- Other storage without energy: Cryostation (uranium above all, also titanium, wood, unobtainium; paid in a little eludium) and Void Rift (`js/time.js`, 2% on every cap, paid in void). Accelerators raise titanium, gold and wood for 2 energy. AI Cores raise some too, but their energy draw grows.
- Spaceport (`js/buildings.js`, second stage of `warehouse`): each adds 0.85% to the storage of Lunar Outposts, Planet Crackers and Cryostations, so it is worth more the more of those you own, and it multiplies with Cryostations. Only its starchart price climbs steeply (1.35); eludium is the real cost. Energy is 5 each up to 10, then the draw of each extra one grows by 1. With Freightful Exchange it also adds 0.5 trade volume (1 with Transport Superposition): bigger trades, same crystals per unobtainium. A cap comparison that skips Spaceports overpays for Cryostations.
- Terraforming Station: one kitten slot each, times `1 + UDR(hydroponics, 100)`; also no energy.
- HR Harvester output is 1 until year 40,000, then grows by UDR; Umbra boosts apply on top.

## Building prices

`js/buildings.js`: `getPriceRatioWithAccessor`, `getPricesWithAccessor`. Ask the engine with `game.bld.getPrices(name)`.

- Buildings: `base * ratio^count`, less cost reductions. `ratio` is the base `priceRatio` plus perk, map and per-building reductions, passed through LDR with limit `priceRatio - 1`. Effective ratios differ widely between buildings after perks.
- Space buildings (`js/space.js`, `PlanetBuildingBtnController.getPrices`): `base * priceRatio^count`, except oil, which always grows at 1.05 and has its own reduction.
- Ziggurat upgrades (`js/religion.js`): ivory has its own ratio (the Unicorn Tears reward). Chronoforge, void space and Cryptotheology: `base * priceRatio^count`.

## Crafting and caps

`game.js`: `getResCraftRatio`. `js/workshop.js`: `getCraftPrice`, `craft`, `fastforward`.

- Each craft yields `1 + ratio`. Base ratio: `craftRatio` + engineer leader. Per resource: `<name>CraftRatio`, `<name>GlobalCraftRatio`; blueprints add CAD per library, academy, observatory and biolab. Wood uses the refine ratios instead.
- Input prices are fixed, except manuscripts under Tradition (20 parchment, 300 culture) and the starchart cost of ships (satellites).
- Compendia add 10 science cap each, up to the science cap that buildings give. Compendia beyond that add no cap.
- Manuscripts raise culture cap by `UDR(count, 0.01) * (1 + cultureFromManuscripts)`, and faith cap too under Lizard Priests.
- These caps are recomputed only by `workshop.fastforward` (the tick).

## Religion

`js/religion.js`: `praise`, `getSolarRevolutionRatio`, `getApocryphaBonus`, `_resetFaithInternal`, `transcend`, `zigguratUpgrades`, `transcendenceUpgrades`. In code, worship is `religion.faith`, epiphany `religion.faithRatio`, and faith is the resource.

- Praise: worship gains `faith * (1 + 0.1 * UDR(epiphany, 0.1))`.
- Order of the Sun upgrades appear once worship reaches their threshold (Solar Revolution: 1,000) and cost faith and gold.
- Solar Revolution bonus: `UDR(worship, 1000) / 100`, through LDR with limit `10 + solarRevolutionLimit` (Black Obelisk: 0.05 per tier each; plus the tier itself once Atheism is completed), then times `1 + faithSolarRevolutionBoost`.
- Adore: epiphany gains `worship / 1,000,000 * (tier + 1)^2 * 1.01`, worship drops to 0. A reset with Apocrypha does the same without the 1.01.
- Transcend: spends epiphany. With `x = e^tier / 10`, the total cost to a tier is `0.05 * x * (x + 1)`.
- Void Order turns 10% of faith production into worship, more with Void Resonators.
- Conversions: 2,500 unicorns to one tear per Ziggurat; 25 alicorns to `1 + tcRefineRatio` time crystals; 10,000 tears to 1 sorrow (cap `17 + blsLimit`).
- Cryptotheology costs relics, unlocks by tier and survives resets. By tier: Black Obelisk 1 (Solar Revolution limit), Black Nexus 3 (relics per refine), Black Core 5 (sorrow cap), Singularity 7 (storage), Black Library 9 (compendium cap), Black Radiance 12 (necrocorns), Blazar 15 (time ratio, Resource Retrieval).

## Resets and carry-over

`game.js`: `reset`, `_resetInternal`. `js/challenges.js`: `applyPending`, `calculateReserveResources`, `addReserves`. `js/resources.js`: `persists` flags.

Let `r` be 1.5% per Chronosphere.

| Carried in full | Carried by share | Lost |
|---|---|---|
| paragon, burned paragon, sorrow, temporal flux; time crystals with Anachronomancy; perks, Cryptotheology, transcendence tier, epiphany, achievements, challenge completions; Temporal Presses up to 10 per 1000 Years completion | ordinary resources, relics and void included: `amount * r`; crafted ones (not wood), only with Flux Condensator: `sqrt(amount) * r * 100` | unicorns, alicorns, necrocorns, tears, furs, ivory, spice, zebras, gflops, hashrates; buildings, space, science, workshop, policies, embassies, Leviathan energy, worship, Order of the Sun, ziggurat upgrades, Chronoforge (furnaces included), void space; kittens beyond Cryochambers |

- **Entering a challenge** (Apply Pending Changes) turns the shares into reserves, removes Chronospheres, then resets. Time crystals are never reserved.
- **Reclaim reserves** appears with no challenge active and Iron Will off. A capped resource is raised to the reserve (which may exceed the cap); an uncapped one is added. Unclaimed reserves survive later resets.
- The normal Reset button clears pending challenges.
- A reset pays one paragon per kitten above 70 (`getResetPrestige`). Paragon (`js/prestige.js`) adds 0.1% storage per point without diminishing; its production bonus stops growing around +200%, so late paragon is only storage.
- Burned paragon gives half as much storage as unburned (and up to +100% production) before year 40,000. From year 40,000 it gives double (and up to +400%). Burning cannot be undone, and a reset goes back to the low rate because the year restarts. The Yesod chain adds 5% to all these bonuses per perk, but the paragon it costs is worth more as storage until you own many times the price.

## Energy

`js/resources.js`: `update`, `getEnergyDelta`. `js/buildings.js`: effect totals.

- In deficit, `productionRatio`, `magnetoRatio` and `spaceRatio` effects are multiplied by `production / consumption` (floor 0.25; the Energy challenge reward halves the loss), and yearly antimatter stops.
- Solar farms give less in winter.
- Totals are computed on a tick; see the scripting traps in [AGENTS.md](../AGENTS.md).

## Challenges

`js/challenges.js`: `challenges` (effects, `stackOptions`, completion checks), `researchChallenge`, `applyPending`.

- `on` counts completions and scales the effects; `researched` means completed at least once; `pending` becomes `active` during the reset.
- **1000 Years**: completes when a burn reaches year 1,000; natural years stop at 500. The void cost and time crystal surcharge while active scale with earlier completions, so the first run pays neither. Rewards: half heat, and per completion cheaper burns, furnace efficiency and heat compression; Temporal Press automation from 2 completions (or 3 Blazars).
- **Black Sky**: needs more Space Beacons than completions; reward: faster necrocorns.
- **Unicorn Tears**: unlocks at Leviathan energy 25; reward: cheaper ivory on ziggurat upgrades.

## Calendar, festivals, void

`js/calendar.js`: `tick`, `onNewDay`, `onNewYear`, `cycles`. `js/village.js`: `holdFestival`. `js/resources.js`: `getVoidQuantity`.

- A calendar cycle is 5 years, 10 cycles make a 50-year round. Cycle effects need Numerology, festival effects Numeromancy.
- A festival lasts a year; with Carnivals they stack. Only natural days consume it.
- Temporal paradox: at a season change, 1% chance per Chronosphere; lasts `10 + temporalParadoxDay` days, each giving void, and no beacon relics.
- Antimatter and temporal flux are yearly production, so per-tick rates (the app's included) show no source for them.

## Offline progress

`js/time.js`: `calculateRedshift`, `applyRedshift`; queue `getFirstItemEtaDay`. `js/calendar.js`: `fastForward`.

- Needs Options > offline progression (forced on mobile). Capped at 40 years (about 8 h 53); 10 years before year 1,000 without paragon.
- The queue buys its first item as soon as production allows, then the next. An item that production alone cannot reach (over storage, or relics, which have no per-tick rate) blocks the queue for the rest of the time.
- Each queue purchase takes whole years (the wait is rounded up, at least one), so 6 hours fit at most 27 purchases.
- The queue also stops on any resource without a storage cap that is short at that moment (ivory, tears, crafted ones), even if it is being produced.
- Engineers keep crafting, before storage limits apply. Set to eludium, they use unobtainium that would overflow.
- AI Core gflops need their own option, "Enable offline gigaflops progression"; Entanglement Stations then turn them into hashrates.
- Calendar gains (beacon relics, void, antimatter, astronomical events, years) are credited at the end, after queue purchases.
- Happens: production, necrocorn growth, heat cooling and furnace automation, temporal flux gain.
- Does not happen: Leviathan timer or visits, calendar cycle, festival days, trading.
