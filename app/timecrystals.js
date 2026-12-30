/* Time crystals: what burning one brings back, what trading earns, and what raises either. */
(function(){
"use strict";

var core = window.kgcore;
var ALICORNS_PER_REFINE = 25;
var CYCLES = 10;

function redmoonIndex(game){
	return game.calendar.cycles.map(function(c){ return c.name; }).indexOf("redmoon");
}

/* Production per tick as it would be in the given calendar cycle, with or without a festival. */
function inCycle(game, cycle, festival){
	var cal = game.calendar;
	cal.cycle = cycle;
	cal.festivalDays = festival ? cal.daysPerSeason * cal.seasonsPerYear : 0;
	game.upgrade({spaceBuilding: game.space.spaceBuildingsMap});
	game.updateCaches();
	return {
		unobtainium: game.getResourcePerTick("unobtainium", true),
		alicorn: game.getResourcePerTick("alicorn", true)
	};
}

/* Unobtainium per tick that engineers turn into eludium. */
function engineersEatPerTick(game){
	var craft = game.workshop.getCraft("eludium");
	if (!craft.value) { return 0; }
	var price = game.workshop.getCraftPrice(craft).filter(function(p){ return p.name === "unobtainium"; })[0];
	return price ? game.workshop.getEffectEngineer(craft.name, false) * price.val : 0;
}

function heatPerBurn(game){
	return game.challenges.getChallenge("1000Years").researched ? 5 : 10;
}

/* Burning a whole round of cycles needs that much heat to fit under the limit, or the price goes up. */
function roundHeat(game){
	return game.calendar.yearsPerCycle * CYCLES * heatPerBurn(game);
}

/*
 * return* is time crystals back per crystal burned (before heat penalties).
 * returnRound covers a full round with a festival running: burned years do not use up festival days.
 * perHour* is time crystals from trading what normal play produces.
 */
function model(){
	var game = core.game(), diplomacy = game.diplomacy, cal = game.calendar;
	var race = diplomacy.get("leviathans");
	var sell = race.sells.filter(function(s){ return s.name === "timeCrystal"; })[0];
	var ratio = 1 + diplomacy.getTradeRatio() + diplomacy.calculateTradeBonusFromPolicies(race.name, game) +
		game.challenges.getChallenge("pacifism").getTradeBonusEffect(game);
	// average outcome: bad standing makes that share of trades fail, good standing gives that share 25% more
	var standing = diplomacy.getFinalStanding(race);
	var outcome = standing < 0 ? 1 + standing : 1 + 0.25 * Math.min(standing, 1);
	var volume = diplomacy.getTradeVolume();
	var perTrade = sell.value * diplomacy.getResourceTradeChance(sell, race) * ratio * (1 + race.energy * 0.02) *
		volume * outcome;
	var tradePrice = race.buys[0].val * volume;

	var ticksPerYear = cal.ticksPerDay * cal.daysPerSeason * cal.seasonsPerYear;
	var skipped = ticksPerYear * game.getEffect("shatterTCGain") * (1 + game.getEffect("rrRatio"));
	var eatenPerTick = engineersEatPerTick(game);
	// engineers only work through skipped years once Chrono Engineers is researched
	var eaten = game.workshop.get("chronoEngineers").researched ? eatenPerTick * skipped : 0;
	var refine = 1 + game.getEffect("tcRefineRatio");
	var burnPrice = 1 + game.getEffect("shatterCostReduction") + game.getEffect("shatterCostIncreaseChallenge");

	/*
	 * Burning makes heat, the Chrono Furnace stores it as it cools, and its automation
	 * spends each 100 on a year that costs no crystal and makes no new heat.
	 */
	var furnace = game.time.getCFU("blastFurnace");
	var freeYears = furnace.val && furnace.isAutomationEnabled ?
		heatPerBurn(game) * (1 + game.getEffect("heatEfficiency")) / 100 : 0;

	function back(y){
		var unobtainium = Math.max(0, y.unobtainium * skipped - eaten);
		return (unobtainium / tradePrice * perTrade + y.alicorn * skipped / ALICORNS_PER_REFINE * refine) / burnPrice * (1 + freeYears);
	}
	/*
	 * Burning a full round lands on the first day of the same calendar year, so one can live in
	 * Redmoon and burn a round each time enough heat has cooled. Assumes furnace automation is off,
	 * since its free years would leave Redmoon.
	 */
	function redmoonLoop(round, festive){
		var years = cal.yearsPerCycle * CYCLES;
		var interval = roundHeat(game) / game.getEffect("heatPerTick");
		if (roundHeat(game) > game.getEffect("heatMax") || interval > ticksPerYear * cal.yearsPerCycle) { return null; }
		// the days already lived this year are not skipped
		var lived = interval < ticksPerYear ? interval / ticksPerYear : 0.5;
		var skippedUnobtainium = Math.max(0, round.unobtainium * skipped - eaten) * years - Math.max(0, festive.unobtainium * skipped - eaten) * lived;
		var skippedAlicorns = (round.alicorn * years - festive.alicorn * lived) * skipped;
		var toCrystals = function(unobtainium, alicorns){
			return unobtainium / tradePrice * perTrade + alicorns / ALICORNS_PER_REFINE * refine;
		};
		// anything over the storage cap is lost before it can be traded
		var burned = toCrystals(Math.min(skippedUnobtainium, game.resPool.get("unobtainium").maxValue), skippedAlicorns);
		var living = toCrystals(Math.max(0, festive.unobtainium - eatenPerTick) * interval, festive.alicorn * interval);
		var price = years * burnPrice;
		if (burned <= price) { return null; }
		return {
			perHour: (living + burned - price) * game.ticksPerSecond * 3600 / interval,
			seconds: interval / game.ticksPerSecond, price: price, back: burned
		};
	}
	function hourly(perTick){
		return Math.max(0, perTick - eatenPerTick) * game.ticksPerSecond * 3600 / tradePrice * perTrade;
	}

	var cycle = cal.cycle, festivalDays = cal.festivalDays;
	var festivals = game.prestige.getPerk("numeromancy").researched;
	var average = {unobtainium: 0, alicorn: 0}, round = {unobtainium: 0, alicorn: 0};
	for (var i = 0; i < CYCLES; i++){
		var y = inCycle(game, i, false);
		average.unobtainium += y.unobtainium / CYCLES;
		average.alicorn += y.alicorn / CYCLES;
		var f = inCycle(game, i, festivals);
		round.unobtainium += f.unobtainium / CYCLES;
		round.alicorn += f.alicorn / CYCLES;
	}
	var redmoon = inCycle(game, redmoonIndex(game), false);
	var festive = inCycle(game, redmoonIndex(game), festivals);
	cal.cycle = cycle;
	cal.festivalDays = festivalDays;
	game.upgrade({spaceBuilding: game.space.spaceBuildingsMap});
	game.updateCaches();

	return {
		perTrade: perTrade, tradePrice: tradePrice, engineersEat: eaten, freeYears: freeYears,
		returnAverage: back(average), returnRound: back(round), loop: redmoonLoop(round, festive), returnFestival: back(festive),
		perHourAverage: hourly(average.unobtainium), perHourRedmoon: hourly(redmoon.unobtainium), perHourFestival: hourly(festive.unobtainium)
	};
}

/* Changes that cost no production: each is applied to the loaded game, then measured. */
function freeChanges(loop){
	var game = core.game(), out = [];
	var leader = game.village.leader;
	var merchant = game.village.sim.kittens.filter(function(k){ return k.trait && k.trait.name === "merchant"; })
		.sort(function(a, b){ return b.rank - a.rank; })[0];
	if (merchant && !(leader && leader.trait.name === "merchant")){
		out.push({
			label: "Make " + merchant.name + " " + merchant.surname + " your leader",
			detail: "Merchant, rank " + merchant.rank,
			apply: function(){
				var kitten = game.village.sim.kittens.filter(function(k){ return k.trait && k.trait.name === "merchant"; })
					.sort(function(a, b){ return b.rank - a.rank; })[0];
				game.village.makeLeader(kitten);
			}
		});
	}
	var eludium = game.workshop.getCraft("eludium");
	if (game.workshop.get("chronoEngineers").researched && eludium.value > 0){
		out.push({
			label: "Take your " + eludium.value + " engineers off eludium",
			detail: "They keep crafting during skipped years",
			apply: function(){ game.workshop.getCraft("eludium").value = 0; }
		});
	}
	var furnace = game.time.getCFU("blastFurnace");
	// in a Redmoon loop its free years do harm: they move the calendar out of Redmoon
	if (furnace.val && !furnace.isAutomationEnabled && !loop){
		out.push({
			label: "Turn on Chrono Furnace automation",
			detail: "Stored heat becomes free skipped years",
			apply: function(){ game.time.getCFU("blastFurnace").isAutomationEnabled = true; }
		});
	}
	var necrocorns = Math.floor(game.resPool.get("necrocorn").value);
	var race = game.diplomacy.get("leviathans");
	if (race.energy < game.diplomacy.getMarkerCap()){
		if (necrocorns >= 1){
			out.push({
				label: "Feed your " + necrocorns + " necrocorn" + (necrocorns > 1 ? "s" : "") + " to the Leviathans",
				detail: "Energy " + race.energy + " of " + game.diplomacy.getMarkerCap(),
				apply: function(){ game.diplomacy.feedElders(necrocorns); }
			});
		} else {
			out.push({
				label: "Feed each new necrocorn to the Leviathans",
				detail: "Energy " + race.energy + " of " + game.diplomacy.getMarkerCap() + "; gain shown is for one",
				apply: function(){ game.diplomacy.get("leviathans").energy += 1 + game.getEffect("feedEldersEfficiencyRatio"); }
			});
		}
	}
	return out;
}

function changed(a, b){
	var differs = function(x, y){ return Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x)); };
	return ["returnRound", "returnFestival", "perHourAverage", "perHourFestival"].some(function(key){ return differs(a[key], b[key]); }) ||
		differs(a.loop ? a.loop.perHour : 0, b.loop ? b.loop.perHour : 0);
}

function available(){
	var game = core.game(), race = game.diplomacy.get("leviathans");
	return !!(game.resPool.get("timeCrystal").unlocked && (race.unlocked || race.energy || game.resPool.get("unobtainium").value));
}

function timeCrystals(raw){
	core.loadSave(raw);
	core.settle();
	var game = core.game(), cal = game.calendar;
	if (!available()) { return {available: false}; }

	var redmoon = redmoonIndex(game);
	var ticksPerHour = game.ticksPerSecond * 3600;
	var heatPerTick = game.getEffect("heatPerTick");
	var alicorns = game.resPool.get("alicorn").value;
	var out = {
		available: true,
		crystals: game.resPool.get("timeCrystal").value,
		alicorns: alicorns,
		refine: Math.floor(Math.max(0, alicorns - ALICORNS_PER_REFINE) / ALICORNS_PER_REFINE) * (1 + game.getEffect("tcRefineRatio")),
		leviathansHere: !!game.diplomacy.get("leviathans").unlocked,
		unobtainium: {value: game.resPool.get("unobtainium").value, max: game.resPool.get("unobtainium").maxValue},
		heat: {
			now: game.time.heat, max: game.getEffect("heatMax"), perBurn: heatPerBurn(game), perRound: roundHeat(game),
			coolsPerSecond: heatPerTick * game.ticksPerSecond,
			automated: !!(game.time.getCFU("blastFurnace").val && game.time.getCFU("blastFurnace").isAutomationEnabled),
			freeBurns: Math.max(0, Math.floor((game.getEffect("heatMax") - game.time.heat) / heatPerBurn(game))),
			burnsPerHour: heatPerTick * ticksPerHour / heatPerBurn(game)
		},
		calendar: {
			year: cal.year, title: cal.cycles[cal.cycle].title, redmoonTitle: cal.cycles[redmoon].title,
			inRedmoon: cal.cycle === redmoon, yearsLeft: cal.yearsPerCycle - cal.cycleYear,
			yearsToRedmoon: ((redmoon - cal.cycle + CYCLES) % CYCLES || CYCLES) * cal.yearsPerCycle - cal.cycleYear,
			yearsPerCycle: cal.yearsPerCycle, yearsPerRound: cal.yearsPerCycle * CYCLES,
			festivalYears: cal.festivalDays / (cal.daysPerSeason * cal.seasonsPerYear),
			secondsPerYear: cal.ticksPerDay * cal.daysPerSeason * cal.seasonsPerYear / game.ticksPerSecond,
			festivals: game.prestige.getPerk("numeromancy").researched,
			festivalsPerCycle: game.prestige.getPerk("carnivals").researched ? cal.yearsPerCycle : 1
		}
	};

	var list = core.candidates();
	var ctx = core.context();
	ctx.caps = core.caps();
	list.forEach(function(c){
		var k = core.cost(c, ctx);
		c.blocked = k.capped.length > 0 || k.missing.length > 0;
		c.capped = k.capped;
		c.wait = k.wait;
		c.missing = k.missing;
	});
	var base = out.now = model();
	var free = freeChanges(base.loop);

	var levers = [];
	free.forEach(function(change){
		core.loadSave(raw);
		core.settle();
		change.apply();
		var after = model();
		if (changed(base, after)) { levers.push({label: change.label, detail: change.detail, free: true, after: after}); }
	});
	list.forEach(function(c){
		core.loadSave(raw);
		core.purchase(c);
		var after = model();
		if (c.id === "ressourceRetrieval"){
			var price = c.prices.filter(function(p){ return p.name === "timeCrystal"; })[0];
			if (price) { out.retrieval = {level: c.count + 1, price: price.val, returnAfter: after.returnRound, loopAfter: after.loop && after.loop.perHour}; }
		}
		if (changed(base, after)){
			levers.push({
				label: c.label, detail: "", free: false, after: after,
				kind: c.kind, id: c.id, count: c.count, prices: c.prices, blocked: c.blocked, capped: c.capped, wait: c.wait, missing: c.missing
			});
		}
	});
	core.loadSave(raw);

	levers.sort(function(a, b){
		return (b.free - a.free) || ((b.after.loop ? b.after.loop.perHour : 0) - (a.after.loop ? a.after.loop.perHour : 0)) ||
			(b.after.returnRound - a.after.returnRound) || (b.after.perHourAverage - a.after.perHourAverage);
	});
	out.levers = levers;
	var titles = {};
	game.resPool.resources.forEach(function(res){ titles[res.name] = res.title || res.name; });
	out.titles = titles;
	return out;
}

// shared with religion.js
core.crystalsAvailable = available;
core.crystalModel = model;
window.kgopt.timeCrystals = timeCrystals;
})();
