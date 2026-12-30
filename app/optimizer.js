/* Runs inside engine.html: the real game evaluates the save, we only compare before/after. */
(function(){
"use strict";

var SAVE_KEY = "com.nuclearunicorn.kittengame.savedata";
var SEASONS = 4;
var game = null;

function boot(){
	window.gamePage = window.game = game = new com.nuclearunicorn.game.ui.GamePage();
	game.setUI(new classes.ui.UISystem("gameContainerId"));
	game.resetState();
	snapshot();
}

/*
 * Purchases rewrite effects, prices and flags on metadata objects that neither resetState()
 * nor load() restores, so one evaluation would leak into the next. Keep a pristine copy.
 */
var pristine = [];

function copy(value){
	if (Array.isArray(value)) { return value.map(copy); }
	if (value && Object.getPrototypeOf(value) === Object.prototype){
		var out = {};
		for (var key in value) { out[key] = copy(value[key]); }
		return out;
	}
	return value;
}

/* Restore in place: the engine holds references to these objects. */
function restore(target, source){
	for (var key in target){
		if (!(key in source) && Object.prototype.hasOwnProperty.call(target, key)) { delete target[key]; }
	}
	for (var key2 in source){
		var from = source[key2], to = target[key2];
		if (from && to && typeof from === "object" && Array.isArray(from) === Array.isArray(to) &&
				(Array.isArray(from) || Object.getPrototypeOf(from) === Object.prototype)){
			restore(to, from);
			if (Array.isArray(to)) { to.length = from.length; }
		} else {
			target[key2] = copy(from);
		}
	}
}

function snapshot(){
	var managers = game.managers.concat([game.village, game.calendar, game.religion.pactsManager]);
	managers.forEach(function(manager){
		for (var key in manager){
			var list = manager[key];
			if (Array.isArray(list) && list.length && list[0] && typeof list[0].name === "string"){
				pristine.push({target: list, source: copy(list)});
			}
		}
	});
}

function loadSave(raw){
	pristine.forEach(function(p){ restore(p.target, p.source); });
	LCstorage[SAVE_KEY] = raw;
	// load() renders nothing useful here and logs every manager
	var log = console.log;
	console.log = function(){};
	try {
		if (!game.load()) { throw new Error("The game could not load this save."); }
	} finally {
		console.log = log;
	}
}

/* Per-second net rate of every resource, averaged over the four seasons. */
function rates(){
	var out = {}, season = game.calendar.season, weather = game.calendar.weather;
	game.resPool.resources.forEach(function(res){ out[res.name] = 0; });
	for (var s = 0; s < SEASONS; s++){
		game.calendar.season = s;
		game.calendar.weather = null;
		game.resPool.resources.forEach(function(res){
			if (!res.calculatePerTick) { return; }
			var perTick = game.calcResourcePerTick(res.name) + game.getResourcePerTickConvertion(res.name);
			out[res.name] += perTick * game.ticksPerSecond / SEASONS;
		});
	}
	game.calendar.season = season;
	game.calendar.weather = weather;
	// relics arrive once a day, not once a tick
	out.relic = (out.relic || 0) + game.getEffect("relicPerDay") * game.ticksPerSecond / game.calendar.ticksPerDay;
	return out;
}

function caps(){
	var out = {};
	game.resPool.resources.forEach(function(res){ out[res.name] = res.maxValue || 0; });
	return out;
}

/* Some space buildings (space beacon relics, hashrate level) only set their effects when a tick runs their action. */
function updateSpaceEffects(){
	var gflops = game.resPool.get("gflops"), hashrates = game.resPool.get("hashrates");
	var had = [gflops.value, hashrates.value];
	game.space.planets.forEach(function(planet){
		planet.buildings.forEach(function(b){
			if (!b.action || !b.val) { return; }
			b.action(b, game);
			game.calendar.cycleEffectsBasics(b.effects, b.name);
		});
	});
	// entanglers also burn gflops: this is not a tick, so put them back
	gflops.value = had[0];
	hashrates.value = had[1];
}

/* Bring the loaded game to the state a running one is in. Baseline and purchases must both go through this. */
function settle(){
	// twice: some caps depend on values the first pass only just computed
	for (var pass = 0; pass < 2; pass++){
		game.calculateAllEffects();
		game.updateCaches();
		// set on every tick by the game; left at 0, every kitten counts as overcrowding
		game.village.maxKittens = Math.floor(game.getEffect("maxKittens"));
		game.village.sim.maxKittens = game.village.calculateSimMaxKittens();
		game.village.updateHappines();
		game.village.updateResourceProduction();
		// compendium, manuscript and tanker caps are set on a tick; 0 days means nothing gets crafted
		game.workshop.fastforward(0);
		game.updateCaches();
		game.resPool.updateMaxValueAll();
		// converters (smelter, calciner...) only set their effects when a tick runs their action
		game.bld.update();
		updateSpaceEffects();
		game.updateCaches();
	}
}

/* What one extra kitten adds: its share of village output, minus what it eats. */
function kittenDelta(count){
	var kittens = game.village.getKittens();
	var out = {};
	if (!kittens || count <= 0) { return out; }
	var withJobs = rates();
	var getResProduction = game.village.getResProduction;
	game.village.getResProduction = function(){ return {}; };
	var withoutJobs = rates();
	game.village.getResProduction = getResProduction;
	var consumption = game.village.getResConsumption();
	for (var name in withJobs){
		var eaten = (consumption[name] || 0) * (1 + game.getEffect(name + "DemandRatio")) * game.ticksPerSecond;
		var delta = (withJobs[name] - withoutJobs[name] + eaten) * count / kittens;
		if (delta) { out[name] = delta; }
	}
	return out;
}

/* Every purchasable thing the game would currently show. */
function candidates(){
	var list = [];
	function add(kind, group, controller, options){
		var model = controller.fetchModel(options);
		var meta = model.metadata;
		if (!meta || !model.visible || !model.prices || !model.prices.length) { return; }
		list.push({
			kind: kind, group: group, id: meta.name,
			label: meta.label || (meta.stages && meta.stages[meta.stage || 0].label) || meta.name,
			count: meta.val || 0,
			prices: model.prices.filter(function(p){ return p.val > 0; }).map(function(p){ return {name: p.name, val: p.val}; }),
			unlocks: unlockLabels(meta.unlocks)
		});
	}

	var bld = new classes.ui.btn.BuildingBtnModernController(game);
	game.bld.buildingsData.forEach(function(b){
		if (game.bld.get(b.name).unlocked) { add("building", "Buildings", bld, {key: b.name, building: b.name}); }
	});

	var tech = new com.nuclearunicorn.game.ui.TechButtonController(game);
	game.science.techs.forEach(function(t){
		if (t.unlocked && !t.researched) { add("tech", "Science", tech, {id: t.name}); }
	});

	var upgrade = new com.nuclearunicorn.game.ui.UpgradeButtonController(game);
	game.workshop.upgrades.forEach(function(u){
		if (u.unlocked && !u.researched && game.workshopTab.visible) { add("upgrade", "Workshop", upgrade, {id: u.name}); }
	});

	var program = new com.nuclearunicorn.game.ui.SpaceProgramBtnController(game);
	game.space.programs.forEach(function(p){
		if (game.spaceTab.visible && p.unlocked && !p.val) { add("program", "Space", program, {id: p.name}); }
	});
	var planetBld = new classes.ui.space.PlanetBuildingBtnController(game);
	game.space.planets.forEach(function(planet){
		planet.buildings.forEach(function(b){
			if (planet.unlocked && planet.reached && b.unlocked) { add("space", "Space", planetBld, {id: b.name}); }
		});
	});

	if (game.religionTab.visible){
		var ziggurat = new com.nuclearunicorn.game.ui.ZigguratBtnController(game);
		game.religion.zigguratUpgrades.forEach(function(z){
			if (game.bld.get("ziggurat").on > 0 && z.unlocked) { add("ziggurat", "Religion", ziggurat, {id: z.name}); }
		});
		var religion = new com.nuclearunicorn.game.ui.ReligionBtnController(game);
		game.religion.religionUpgrades.forEach(function(r){
			if (!(r.noStackable && r.on)) { add("religion", "Religion", religion, {id: r.name}); }
		});
		var crypto = new classes.ui.TranscendenceBtnController(game);
		game.religion.transcendenceUpgrades.forEach(function(t){
			if (game.religion.getRU("transcendence").on && t.unlocked) { add("transcendence", "Religion", crypto, {id: t.name}); }
		});
	}

	if (game.timeTab.visible){
		var chrono = new classes.ui.time.ChronoforgeBtnController(game);
		if (game.workshop.get("chronoforge").researched){
			game.time.chronoforgeUpgrades.forEach(function(c){
				if (c.unlocked) { add("chronoforge", "Time", chrono, {id: c.name}); }
			});
		}
		var voidSpace = new classes.ui.time.VoidSpaceBtnController(game);
		if (game.science.get("voidSpace").researched){
			game.time.voidspaceUpgrades.forEach(function(v){
				if (v.unlocked && !(v.limitBuild && v.val >= v.limitBuild)) { add("voidspace", "Time", voidSpace, {id: v.name}); }
			});
		}
	}
	return list;
}

function unlockLabels(unlocks){
	var out = [];
	var lookup = {
		buildings: function(n){ var b = game.bld.getBuildingExt(n); return b && b.get("label"); },
		tech: function(n){ var t = game.science.get(n); return t && t.label; },
		upgrades: function(n){ var u = game.workshop.get(n); return u && u.label; },
		crafts: function(n){ var c = game.workshop.getCraft(n); return c && c.label; },
		jobs: function(n){ var j = game.village.getJob(n); return j && j.title; }
	};
	for (var kind in unlocks){
		if (!lookup[kind]) { continue; }
		unlocks[kind].forEach(function(n){
			var label = lookup[kind](n);
			if (label) { out.push(label); }
		});
	}
	return out;
}

/* Apply a purchase to the loaded game. The caller reloads the save to undo it. */
function purchase(c){
	var meta;
	switch (c.kind){
		case "building": meta = game.bld.get(c.id); break;
		case "tech": meta = game.science.get(c.id); break;
		case "upgrade": meta = game.workshop.get(c.id); break;
		case "program": meta = game.space.getProgram(c.id); break;
		case "space": meta = game.space.getBuilding(c.id); break;
		case "ziggurat": meta = game.religion.getZU(c.id); break;
		case "religion": meta = game.religion.getRU(c.id); break;
		case "transcendence": meta = game.religion.getTU(c.id); break;
		case "chronoforge": meta = game.time.getCFU(c.id); break;
		case "voidspace": meta = game.time.getVSU(c.id); break;
	}
	if (c.kind === "tech" || c.kind === "upgrade"){
		meta.researched = true;
	} else {
		meta.val++;
		meta.on++;
	}
	if (meta.upgrades) { game.upgrade(meta.upgrades); }
	settle();
}

/* ---- how to get a resource ---- */

function huntYield(){
	var ratio = game.getEffect("hunterRatio") + game.village.getEffectLeader("manager", 0);
	return {
		cost: 100 - game.getEffect("huntCatpowerDiscount"),
		furs: 40 + 32.5 * ratio,
		ivory: (0.45 + 0.02 * ratio) * (25 + 20 * ratio)
	};
}

function recipe(name){
	var craft = game.workshop.getCraft(name);
	if (!craft || !craft.unlocked || !game.workshopTab.visible && name !== "wood") { return null; }
	return {
		yield: 1 + game.getResCraftRatio(name),
		prices: game.workshop.getCraftPrice(craft)
	};
}

/* Seconds to produce qty from nothing, by the quickest known route. */
function produceTime(name, qty, ctx, seen){
	var passive = ctx.rates[name] > 0 ? qty / ctx.rates[name] : Infinity;
	if (seen[name]) { return passive; }
	seen[name] = true;
	var other = Infinity;
	var r = ctx.recipes[name];
	if (r){
		other = Math.max.apply(null, r.prices.map(function(p){ return produceTime(p.name, p.val * qty / r.yield, ctx, seen); }));
	} else if ((name === "furs" || name === "ivory") && ctx.hunt){
		other = produceTime("manpower", qty / ctx.hunt[name] * ctx.hunt.cost, ctx, seen);
	}
	delete seen[name];
	return Math.min(passive, other);
}

/*
 * Break a price list into raw resource demand plus the crafts and hunts needed.
 * With useStock, current stockpiles are spent first.
 */
function expand(prices, ctx, useStock){
	var stock = {};
	var demand = {}, crafts = {}, order = [], hunted = {furs: 0, ivory: 0}, squads = 0;

	function need(name, qty, seen){
		if (useStock){
			if (stock[name] === undefined) { stock[name] = game.resPool.get(name).value; }
			var taken = Math.min(stock[name], qty);
			stock[name] -= taken;
			qty -= taken;
		}
		if (qty <= 1e-9) { return; }
		var passive = ctx.rates[name] > 0 ? qty / ctx.rates[name] : Infinity;
		var quickest = produceTime(name, qty, ctx, {});
		if (quickest < passive && !seen[name]){
			seen[name] = true;
			var r = ctx.recipes[name];
			if (r){
				var batches = Math.ceil(qty / r.yield);
				r.prices.forEach(function(p){ need(p.name, p.val * batches, seen); });
				if (!crafts[name]) { order.push(name); }
				crafts[name] = (crafts[name] || 0) + batches;
			} else {
				// one hunt yields furs and ivory together: don't pay for it twice
				hunted[name] += qty;
				var more = Math.ceil(hunted[name] / ctx.hunt[name]) - squads;
				if (more > 0){
					squads += more;
					need("manpower", more * ctx.hunt.cost, seen);
				}
			}
			delete seen[name];
			return;
		}
		demand[name] = (demand[name] || 0) + qty;
	}

	prices.forEach(function(p){ need(p.name, p.val, {}); });
	return {
		demand: demand,
		crafts: order.map(function(n){ return {name: n, amount: crafts[n]}; }),
		hunts: squads
	};
}

/* ---- scoring ---- */

function context(){
	var recipes = {};
	game.workshop.crafts.forEach(function(c){
		var r = recipe(c.name);
		if (r) { recipes[c.name] = r; }
	});
	var zigguratsOn = game.bld.get("ziggurat").on;
	if (game.religionTab.visible && zigguratsOn > 0){
		// unicorn sacrifice behaves like a craft
		recipes.tears = {yield: zigguratsOn, prices: [{name: "unicorns", val: 2500}]};
	}
	if (game.religionTab.visible && game.religion.getZU("blackPyramid").unlocked){
		recipes.sorrow = {yield: 1, prices: [{name: "tears", val: 10000}]};
	}
	return {
		rates: rates(),
		recipes: recipes,
		hunt: game.village.getJob("hunter").unlocked ? huntYield() : null
	};
}

function cost(c, ctx){
	var caps_ = ctx.caps;
	var capped = c.prices.filter(function(p){ return caps_[p.name] > 0 && p.val > caps_[p.name] && p.val > game.resPool.get(p.name).value; })
		.map(function(p){ return {name: p.name, need: p.val, max: caps_[p.name]}; });
	var now = expand(c.prices, ctx, true);
	var full = expand(c.prices, ctx, false);
	var wait = 0, bottleneck = null, missing = [], effort = 0;
	for (var name in now.demand){
		if (!(ctx.rates[name] > 0)) { missing.push(name); continue; }
		var t = now.demand[name] / ctx.rates[name];
		if (t > wait) { wait = t; bottleneck = name; }
	}
	for (var name2 in full.demand){
		if (ctx.rates[name2] > 0) { effort += full.demand[name2] / ctx.rates[name2]; }
		else { effort = Infinity; }
	}
	return {capped: capped, missing: missing, wait: wait, bottleneck: bottleneck, effort: effort, crafts: now.crafts, hunts: now.hunts};
}

/*
 * Gain is in "seconds of production per second": each resource's rate change relative
 * to its current rate, times the user's weight for it.
 */
function score(c, before, weights){
	purchase(c);
	var after = rates(), afterCaps = caps();
	var extraKittens = Math.floor(game.getEffect("maxKittens")) - before.maxKittens;
	var kitten = {};
	if (extraKittens > 0) { kitten = kittenDelta(extraKittens); }

	var rateDelta = [], capDelta = [], started = [], gain = 0;
	for (var name in after){
		var was = before.rates[name], d = after[name] - was + (kitten[name] || 0);
		if (Math.abs(d) >= 0.0005 && Math.abs(d) > Math.abs(was) * 1e-6){
			rateDelta.push({name: name, val: d});
			var weight = weights[name] === undefined ? 1 : weights[name];
			if (was > 0) { gain += weight * d / was; }
			else if (was === 0 && d > 0) { started.push(name); }
		}
		var dc = afterCaps[name] - before.caps[name];
		if (dc > 1e-9) { capDelta.push({name: name, val: dc}); }
	}
	var winter = game.calcResourcePerTick("catnip", {modifiers: {catnip: 0.25}}) + game.getResourcePerTickConvertion("catnip");
	return {
		rateDelta: rateDelta, capDelta: capDelta, started: started, gain: gain,
		kittens: Math.max(0, extraKittens),
		starvationRisk: winter * game.ticksPerSecond + (kitten.catnip || 0) < 0 && (after.catnip + (kitten.catnip || 0) < before.rates.catnip)
	};
}

function analyze(raw, options){
	var weights = (options && options.weights) || {};
	// the game loads unreadable text as an empty game and calls it success
	var parsed = game._parseLSSaveData(raw);
	if (!parsed || !parsed.resources) { throw new Error("Not a Kittens Game save."); }
	loadSave(raw);
	settle();
	var ctx = context();
	ctx.caps = caps();
	var before = {rates: ctx.rates, caps: ctx.caps, maxKittens: Math.floor(game.getEffect("maxKittens"))};
	var list = candidates();
	list.forEach(function(c){
		var k = cost(c, ctx);
		for (var key in k) { c[key] = k[key]; }
	});

	var resources = {};
	game.resPool.resources.forEach(function(res){
		if (res.value > 0 || ctx.rates[res.name]){
			resources[res.name] = {title: res.title || res.name, value: res.value, max: res.maxValue || 0, rate: ctx.rates[res.name]};
		}
	});
	var titles = {};
	game.resPool.resources.forEach(function(res){ titles[res.name] = res.title || res.name; });
	var summary = {
		year: game.calendar.year,
		kittens: game.village.getKittens(),
		maxKittens: game.village.maxKittens || before.maxKittens
	};

	list.forEach(function(c){
		try {
			loadSave(raw);
			var s = score(c, before, weights);
			for (var key in s) { c[key] = s[key]; }
			c.payback = c.gain > 1e-12 && isFinite(c.effort) ? c.effort / c.gain : Infinity;
		} catch (e) {
			console.error("could not evaluate " + c.id, e);
			c.error = String(e.message || e);
			c.payback = Infinity;
			c.rateDelta = []; c.capDelta = []; c.started = []; c.gain = 0;
		}
		c.blocked = c.capped.length > 0 || c.missing.length > 0;
	});
	loadSave(raw);

	// a storage-blocked item points at whatever would raise that cap
	list.forEach(function(c){
		c.capped.forEach(function(cap){
			cap.raisedBy = list.filter(function(o){
				return !o.blocked && o.capDelta.some(function(d){ return d.name === cap.name; });
			}).map(function(o){ return o.label; }).slice(0, 4);
		});
	});

	return {summary: summary, resources: resources, titles: titles, items: list};
}

/* For tests: current-season rates as we compute them, or after letting the game itself tick. */
function inspect(raw, liveTicks){
	loadSave(raw);
	if (liveTicks){
		for (var i = 0; i < liveTicks; i++) { game.updateModel(); }
	} else {
		settle();
	}
	game.updateResources();
	var perSecond = {};
	game.resPool.resources.forEach(function(res){
		perSecond[res.name] = game.getResourcePerTick(res.name, true) * game.ticksPerSecond;
	});
	return {rates: perSecond, caps: caps(), happiness: game.village.happiness};
}

// shared with timecrystals.js and plan.js
window.kgcore = {
	game: function(){ return game; }, loadSave: loadSave, settle: settle, rates: rates, caps: caps,
	candidates: candidates, purchase: purchase, context: context, expand: expand, cost: cost
};
window.kgopt = {ready: new Promise(function(resolve){ boot(); resolve(); }), analyze: analyze, inspect: inspect};
})();
