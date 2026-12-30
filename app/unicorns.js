/* Unicorns, tears, ivory, alicorns, necrocorns: what arrives per hour, what a burn brings, what raises it. */
(function(){
"use strict";

var core = window.kgcore;
var UNICORNS_PER_SACRIFICE = 2500;
var ALICORNS_PER_REFINE = 25;
var KEYS = ["unicorns", "tears", "ivory", "alicorn", "necrocorn", "refine"];

/*
 * Expected values per hour of normal play: the game's per tick production plus the average
 * of its daily random events (unicorn rifts, alicorns from the sky, ivory meteors).
 */
function model(){
	var game = core.game();
	var rates = core.rates();
	var secondsPerDay = game.calendar.ticksPerDay / game.ticksPerSecond;
	var time = 1 + game.getEffect("timeRatio") * 0.25;
	var luck = (game.prestige.getPerk("unicornmancy").researched ? 1.1 : 1) * time;
	var days = 3600 / secondsPerDay;
	var chance = function(value){ return Math.min(1, value); };

	var rifts = chance(game.getEffect("riftChance") * luck) * days * 500 * (1 + game.getEffect("unicornsRatioReligion") * 0.1);
	var skyAlicorns = chance(game.getEffect("alicornChance") * (1 + game.getLimitedDR(game.getEffect("alicornPerTickRatio"), 1.2))) * days;
	// rand(1500) averages 749.5
	var meteors = chance(game.getEffect("ivoryMeteorChance") * luck) * days * (250 + 749.5 * (1 + game.getEffect("ivoryMeteorRatio")));
	var hunting = game.village.getJob("hunter").unlocked && rates.manpower > 0 ?
		rates.manpower * 3600 / (100 - game.getEffect("huntCatpowerDiscount")) * core.context().hunt.ivory : 0;

	var unicorns = rates.unicorns * 3600 + rifts;
	var ticksPerHour = game.ticksPerSecond * 3600;
	var corrupting = game.resPool.get("alicorn").value > 0;
	return {
		unicorns: unicorns,
		tears: unicorns / UNICORNS_PER_SACRIFICE * game.bld.get("ziggurat").on,
		ivory: rates.ivory * 3600 + meteors + hunting,
		ivoryHunting: hunting,
		alicorn: rates.alicorn * 3600 + skyAlicorns,
		necrocorn: corrupting ? game.religion.getCorruptionPerTick(false) * ticksPerHour : 0,
		necrocornHeld: corrupting ? game.religion.getCorruptionPerTick(true) * ticksPerHour : 0,
		refine: 1 + game.getEffect("tcRefineRatio")
	};
}

/* What burning one time crystal brings, in the current season and cycle. Corruption does not advance. */
function perBurn(){
	var game = core.game(), cal = game.calendar;
	var ticks = cal.ticksPerDay * cal.daysPerSeason * cal.seasonsPerYear *
		game.getEffect("shatterTCGain") * (1 + game.getEffect("rrRatio"));
	var out = {};
	["unicorns", "ivory", "alicorn"].forEach(function(name){ out[name] = game.getResourcePerTick(name, true) * ticks; });
	out.tears = out.unicorns / UNICORNS_PER_SACRIFICE * game.bld.get("ziggurat").on;
	return out;
}

function changed(a, b){
	return KEYS.some(function(key){ return Math.abs(a[key] - b[key]) > 1e-6 * Math.max(1e-6, Math.abs(a[key])); });
}

function unicorns(raw){
	core.loadSave(raw);
	core.settle();
	var game = core.game();
	if (!game.resPool.get("unicorns").unlocked && !game.resPool.get("unicorns").value){
		return {available: false};
	}
	var list = core.candidates();
	var ctx = core.context();
	ctx.caps = core.caps();
	list.forEach(function(c){
		var k = core.cost(c, ctx);
		c.blocked = k.capped.length > 0 || k.missing.length > 0;
		c.capped = k.capped;
		c.wait = k.wait;
		c.missing = k.missing;
		c.effort = k.effort;
		c.bottleneck = k.bottleneck;
	});

	var stock = function(name){ return game.resPool.get(name).value; };
	var base = model();
	var out = {
		available: true,
		now: base,
		perBurn: perBurn(),
		stock: {unicorns: stock("unicorns"), tears: stock("tears"), ivory: stock("ivory"), alicorn: stock("alicorn"), necrocorn: stock("necrocorn")},
		sacrifice: {
			tears: Math.floor(stock("unicorns") / UNICORNS_PER_SACRIFICE) * game.bld.get("ziggurat").on,
			crystals: Math.floor(Math.max(0, stock("alicorn") - ALICORNS_PER_REFINE) / ALICORNS_PER_REFINE) * base.refine
		}
	};

	var levers = [];
	list.forEach(function(c){
		core.loadSave(raw);
		core.purchase(c);
		var after = model();
		if (!changed(base, after)) { return; }
		levers.push({
			label: c.label, kind: c.kind, id: c.id, count: c.count, prices: c.prices,
			blocked: c.blocked, capped: c.capped, wait: c.wait, missing: c.missing, bottleneck: c.bottleneck,
			effort: c.effort, after: after
		});
	});
	core.loadSave(raw);

	out.levers = levers;
	var titles = {};
	game.resPool.resources.forEach(function(res){ titles[res.name] = res.title || res.name; });
	out.titles = titles;
	return out;
}

// shared with religion.js
core.herdModel = model;
core.herdPerBurn = perBurn;
window.kgopt.unicorns = unicorns;
})();
