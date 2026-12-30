/* The religion tab as one plan: what each upgrade brings, grouped by the resource it is paid in. */
(function(){
"use strict";

var core = window.kgcore;
var KINDS = ["ziggurat", "religion", "transcendence"];
// an upgrade belongs to the first of these found in its price
var CURRENCIES = ["necrocorn", "relic", "ivory", "unobtainium", "faith"];
var DAY = 24;
var MARKER_PAYBACK = 12;
var MAX_BUYS = 25;

/* Crystals per hour the player can expect: the Redmoon loop if it works, else trading. */
function crystals(){
	if (!core.crystalsAvailable()) { return 0; }
	var m = core.crystalModel();
	return m.loop ? m.loop.perHour : m.perHourAverage;
}

function model(){
	var herd = core.herdModel();
	return {
		crystals: crystals(), necrocorn: herd.necrocorn, relic: core.rates().relic * 3600,
		unicorns: herd.unicorns, ivory: herd.ivory, alicorn: herd.alicorn
	};
}

function load(raw){
	core.loadSave(raw);
	core.settle();
}

function find(id){
	return core.candidates().filter(function(c){ return c.kind === "ziggurat" && c.id === id; })[0];
}

function price(c, name){
	var p = c.prices.filter(function(x){ return x.name === name; })[0];
	return p ? p.val : 0;
}

function fits(c){
	var caps = core.caps();
	return c.prices.every(function(p){ return !(caps[p.name] > 0) || p.val <= caps[p.name]; });
}

/* Crystals per hour gained, for good, by feeding the Leviathans one necrocorn. */
function necrocornWorth(raw, base){
	load(raw);
	var game = core.game(), race = game.diplomacy.get("leviathans");
	if (!base.crystals || race.energy >= game.diplomacy.getMarkerCap()) { return 0; }
	race.energy += 1 + game.getEffect("feedEldersEfficiencyRatio");
	return Math.max(0, crystals() - base.crystals);
}

/*
 * Markers pay back slowly at first: every extra necrocorn raises income from then on,
 * so the gain grows with the square of time.
 */
function markerPlan(raw, worth){
	load(raw);
	var game = core.game();
	if (!worth || !find("marker")) { return null; }
	var crystal = core.crystalModel();
	var steps = [], now = game.religion.getCorruptionPerTick(false);
	if (!now && !(game.resPool.get("alicorn").value > 0)) { return null; }
	for (var n = 0; n < MAX_BUYS; n++){
		var c = find("marker");
		if (!c || !fits(c)) { break; }
		var unobtainium = price(c, "unobtainium");
		core.purchase(c);
		var after = game.religion.getCorruptionPerTick(false);
		var perHour = (after - now) * game.ticksPerSecond * 3600;
		now = after;
		var payback = Math.sqrt(2 * unobtainium / crystal.tradePrice * crystal.perTrade / (perHour * worth));
		if (n > 0 && payback > MARKER_PAYBACK) { break; }
		steps.push({payback: payback, unobtainium: unobtainium, necrocorn: after * game.ticksPerSecond * 3600});
		if (payback > MARKER_PAYBACK) { break; }
	}
	if (!steps.length) { return null; }
	var good = steps.filter(function(s){ return s.payback <= MARKER_PAYBACK; });
	return {
		next: steps[0], count: good.length, within: MARKER_PAYBACK,
		unobtainium: good.reduce(function(sum, s){ return sum + s.unobtainium; }, 0),
		necrocorn: good.length ? good[good.length - 1].necrocorn : 0
	};
}

/* Black Pyramids multiply beacon relics until one costs more sorrow than can be held. */
function pyramidPlan(raw, base){
	load(raw);
	if (!base.relic || !find("blackPyramid")) { return null; }
	var out = {from: find("blackPyramid").count, count: 0, unobtainium: 0, sorrow: 0, relic: base.relic, stop: null};
	for (var n = 0; n < MAX_BUYS; n++){
		var c = find("blackPyramid"), caps = core.caps();
		if (!fits(c)){
			out.stop = c.prices.filter(function(p){ return caps[p.name] > 0 && p.val > caps[p.name]; })[0].name;
			break;
		}
		out.count++;
		out.unobtainium += price(c, "unobtainium");
		out.sorrow += price(c, "sorrow");
		core.purchase(c);
	}
	out.relic = core.rates().relic * 3600;
	return out;
}

/* Entanglement stations raise the hashrate level by themselves, and each level raises beacon relics. */
function hashrate(raw){
	load(raw);
	var game = core.game(), entangler = game.space.getBuilding("entangler"), beacon = game.space.getBuilding("spaceBeacon");
	if (!entangler.on || !beacon.on || !game.getEffect("beaconRelicsPerDay")) { return null; }
	var hashes = game.resPool.get("hashrates"), level = entangler.effects.hashRateLevel;
	var perTick = Math.min(entangler.effects.gflopsConsumption * entangler.on, game.getEffect("gflopsPerTickBase"));
	// the game starts counting levels at 1000 hashes, each needing 1.6 times more
	var missing = 1000 * Math.pow(1.6, level + 1) - hashes.value;
	if (!(perTick > 0) || missing <= 0) { return null; }
	var before = core.rates().relic;
	hashes.value += missing * (1 + 1e-9) + 1e-6;
	core.settle();
	return {level: level + 1, seconds: missing / perTick / game.ticksPerSecond, gain: core.rates().relic / before - 1};
}

/* Adoring trades worship for a permanently stronger praise. Measured after refilling and praising one faith bar. */
function faith(raw, base){
	load(raw);
	var game = core.game(), religion = game.religion;
	if (!religion.getRU("apocripha").on || !(religion.faith > 1)) { return null; }
	var bar = game.resPool.get("faith").maxValue, before = religion.getApocryphaBonus();
	var out = {barSeconds: core.rates().faith > 0 ? bar / core.rates().faith : Infinity, tier: religion.transcendenceTier};
	if (religion.getRU("transcendence").on){
		var next = religion._getTranscendNextPrice();
		out.transcend = {ready: religion.faithRatio > next, progress: religion.faithRatio / next};
	}
	religion._resetFaithInternal(1.01);
	var bonus = religion.getApocryphaBonus();
	religion.faith += bar * (1 + bonus);
	core.settle();
	var after = model();
	var change = function(key){ return base[key] > 0 ? after[key] / base[key] - 1 : 0; };
	out.adore = {praise: (1 + bonus) / (1 + before) - 1, unicorns: change("unicorns"), ivory: change("ivory"), crystals: change("crystals")};
	var worst = Math.min(out.adore.unicorns, out.adore.ivory, out.adore.crystals);
	out.adore.worth = out.adore.praise >= 0.05 && worst > -0.05;
	return out;
}

/* Where ivory comes from: burned years against hunting. */
function ivory(raw, base){
	load(raw);
	var game = core.game(), ctx = core.context();
	var years = game.calendar.yearsPerCycle * game.calendar.cycles.length;
	var hunt = ctx.hunt ? Math.floor(game.resPool.get("manpower").maxValue / ctx.hunt.cost) * ctx.hunt.ivory : 0;
	return {perHour: base.ivory, years: years, perRound: core.herdPerBurn().ivory * years, perHunt: hunt};
}

function religion(raw){
	load(raw);
	var game = core.game();
	var list = core.candidates().filter(function(c){ return KINDS.indexOf(c.kind) >= 0; });
	if (!list.length) { return {available: false}; }
	var ctx = core.context();
	ctx.caps = core.caps();
	var necrocorns = game.resPool.get("necrocorn").value;
	var held = game.resPool.get("alicorn").value > 0 ? game.religion.getCorruptionPerTick(true) * game.ticksPerSecond : 0;
	list.forEach(function(c){
		var k = core.cost(c, ctx);
		for (var key in k) { c[key] = k[key]; }
		// saving necrocorns up means holding some, which slows the next ones
		if (held > 0 && c.missing.indexOf("necrocorn") >= 0){
			c.missing = c.missing.filter(function(name){ return name !== "necrocorn"; });
			var saving = Math.max(0, price(c, "necrocorn") - necrocorns) / held;
			if (saving > c.wait) { c.wait = saving; c.bottleneck = "necrocorn"; }
		}
		c.blocked = k.capped.length > 0 || k.missing.length > 0;
	});
	var base = model();
	var worth = necrocornWorth(raw, base);

	list.forEach(function(c){
		load(raw);
		core.purchase(c);
		c.after = model();
		c.currency = CURRENCIES.filter(function(name){ return price(c, name) > 0; })[0] || "other";
		// crystals over a day of play: a steady gain, plus extra necrocorns that each add income once fed
		c.day = (c.after.crystals - base.crystals) * DAY + (c.after.necrocorn - base.necrocorn) * worth * DAY * DAY / 2;
		c.perCost = c.day / (price(c, c.currency) || Infinity);
		c.herdPerCost = (base.unicorns > 0 ? c.after.unicorns / base.unicorns - 1 : 0) / (price(c, c.currency) || Infinity);
	});
	var groups = CURRENCIES.concat("other").map(function(name){
		var items = list.filter(function(c){ return c.currency === name; });
		items.sort(function(a, b){
			// both unobtainium buys serve different ends, so there the cheaper goes first
			if (name === "unobtainium") { return price(a, name) - price(b, name); }
			return (b.perCost - a.perCost) || (b.herdPerCost - a.herdPerCost);
		});
		return {currency: name, items: items};
	}).filter(function(g){ return g.items.length; });

	var titles = {};
	game.resPool.resources.forEach(function(res){ titles[res.name] = res.title || res.name; });
	var out = {
		available: true, now: base, groups: groups, titles: titles, crystals: base.crystals > 0,
		necrocorns: {stock: necrocorns, worth: worth},
		markers: markerPlan(raw, worth), pyramids: pyramidPlan(raw, base), hashrate: hashrate(raw),
		faith: faith(raw, base), ivory: ivory(raw, base)
	};
	core.loadSave(raw);
	return out;
}

window.kgopt.religion = religion;
})();
