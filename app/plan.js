/* Which storage buys make a blocked purchase possible? Greedy: cheapest cap first. */
(function(){
"use strict";

var core = window.kgcore;
var MAX_BUYS = 600;
// spending all of a stock that cannot be replenished counts like this much production time
var STOCK_PENALTY = 86400;

function total(into, prices){
	var out = {};
	for (var name in into) { out[name] = into[name]; }
	prices.forEach(function(p){ out[p.name] = (out[p.name] || 0) + p.val; });
	return out;
}

function asPrices(map){
	return Object.keys(map).map(function(name){ return {name: name, val: map[name]}; });
}

function find(list, kind, id){
	return list.filter(function(c){ return c.kind === kind && c.id === id; })[0];
}

function unlockPlan(raw, kind, id){
	core.loadSave(raw);
	core.settle();
	var game = core.game();
	var ctx = core.context();
	var target = find(core.candidates(), kind, id);
	if (!target) { throw new Error("Not available in this save: " + id); }

	function short(){
		var caps = core.caps();
		return target.prices.filter(function(p){
			return caps[p.name] > 0 && p.val > caps[p.name] && p.val > game.resPool.get(p.name).value;
		});
	}

	// can everything bought so far be paid with stock plus production?
	function payable(spent){
		var demand = core.expand(asPrices(spent), ctx, true).demand;
		return Object.keys(demand).every(function(name){ return ctx.rates[name] > 0; });
	}

	function effort(prices){
		var demand = core.expand(prices, ctx, false).demand;
		return Object.keys(demand).reduce(function(sum, name){
			if (ctx.rates[name] > 0) { return sum + demand[name] / ctx.rates[name]; }
			var stock = game.resPool.get(name).value;
			return sum + (stock > 0 ? demand[name] / stock * STOCK_PENALTY : Infinity);
		}, 0);
	}

	var unitGain = capGains(raw, target);
	var spent = {}, buys = [], stuck = null;
	var needed = short();
	for (var n = 0; needed.length && n < MAX_BUYS; n++){
		var cap = needed[0].name;
		var before = core.caps();
		var options = core.candidates().filter(function(c){
			return (c.kind !== "tech" && c.kind !== "upgrade" || !find(buys, c.kind, c.id)) &&
				!(c.kind === kind && c.id === id) &&
				c.prices.every(function(p){ return !(before[p.name] > 0) || p.val <= before[p.name] || p.val <= game.resPool.get(p.name).value; });
		});
		var missing = needed[0].val - before[cap];
		var best = null, bestScore = Infinity;
		options.forEach(function(c){
			var gain = (unitGain[cap] || {})[c.kind + ":" + c.id];
			if (!gain || !payable(total(spent, c.prices))) { return; }
			var score = effort(c.prices) / Math.min(gain, missing);
			if (score < bestScore) { best = c; bestScore = score; }
		});
		if (!best) { stuck = cap; break; }
		spent = total(spent, best.prices);
		var entry = find(buys, best.kind, best.id);
		if (entry) { entry.amount++; }
		else { buys.push({kind: best.kind, id: best.id, label: best.label, from: best.count, amount: 1}); }
		core.purchase(best);
		needed = short();
	}
	if (needed.length && !stuck) { stuck = needed[0].name; }

	var caps = {};
	var after = core.caps();
	target.prices.forEach(function(p){ if (after[p.name] > 0) { caps[p.name] = after[p.name]; } });
	// wait and crafts are worked out with today's stock and production
	core.loadSave(raw);
	core.settle();
	var all = core.expand(asPrices(total(spent, target.prices)), ctx, true);
	var wait = 0, bottleneck = null, missingSource = [];
	for (var name in all.demand){
		if (!(ctx.rates[name] > 0)) { missingSource.push(name); continue; }
		var t = all.demand[name] / ctx.rates[name];
		if (t > wait) { wait = t; bottleneck = name; }
	}
	var titles = {};
	game.resPool.resources.forEach(function(res){ titles[res.name] = res.title || res.name; });
	return {
		label: target.label, solved: !stuck, stuck: stuck, buys: buys, total: asPrices(spent), caps: caps,
		crafts: all.crafts, hunts: all.hunts, wait: wait, bottleneck: bottleneck, missing: missingSource, titles: titles
	};
}

/* How much one of each purchase raises the caps that block the target. */
function capGains(raw, target){
	var gains = {};
	core.loadSave(raw);
	core.settle();
	var before = core.caps();
	core.candidates().forEach(function(o){
		core.loadSave(raw);
		core.purchase(o);
		var after = core.caps();
		target.prices.forEach(function(p){
			var gain = after[p.name] - before[p.name];
			if (gain > before[p.name] * 1e-9){
				if (!gains[p.name]) { gains[p.name] = {}; }
				gains[p.name][o.kind + ":" + o.id] = gain;
			}
		});
	});
	core.loadSave(raw);
	core.settle();
	return gains;
}

window.kgopt.unlockPlan = unlockPlan;
})();
