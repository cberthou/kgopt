"use strict";

const $ = (id) => document.getElementById(id);
const store = {
	get save() { return localStorage.getItem("kgopt.save") || ""; },
	set save(v) { try { localStorage.setItem("kgopt.save", v); } catch { /* quota: not worth failing over */ } },
	get weights() { try { return JSON.parse(localStorage.getItem("kgopt.weights")) || {}; } catch { return {}; } },
	set weights(v) { localStorage.setItem("kgopt.weights", JSON.stringify(v)); }
};

let result = null;
let analyzed = "";
let crystals = null;
let herd = null;
let creed = null; // religion view
let herdSort = "alicorn";
const plans = new Map();
let tab = "All";

// textContent everywhere: names and labels originate in a user-supplied save
function el(tag, attrs, ...children) {
	const node = document.createElement(tag);
	Object.assign(node, attrs);
	node.append(...children.filter((c) => c !== null && c !== ""));
	return node;
}

function num(v) {
	const abs = Math.abs(v);
	const units = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "K"]];
	for (const [size, unit] of units) {
		if (abs >= size) return +(v / size).toFixed(2) + unit;
	}
	return String(+v.toFixed(abs < 1 ? 3 : abs < 100 ? 1 : 0));
}

function duration(s) {
	if (!isFinite(s)) return "—";
	if (s <= 0) return "now";
	if (s < 60) return Math.ceil(s) + "s";
	if (s < 3600) return Math.round(s / 60) + "m";
	if (s < 86400) return (s / 3600).toFixed(1) + "h";
	if (s < 86400 * 365) return (s / 86400).toFixed(1) + "d";
	return "> 1y";
}

const title = (name) => result.titles[name] || name;
const list = (items) => items.map((p) => `${num(p.val ?? p.amount)} ${title(p.name)}`).join(", ");
const engine = () => $("engine").contentWindow.kgopt;
const planKey = (item) => item.kind + ":" + item.id;
const pause = () => new Promise((r) => setTimeout(r, 30)); // lets the page repaint before the engine blocks it

function sortKey(item) {
	const mode = $("sort").value;
	if (item.blocked) return Infinity;
	if (mode === "wait") return item.wait;
	if (mode === "payback") return item.payback;
	return item.wait + item.payback;
}

function row(item, rank) {
	const how = [el("div", {}, list(item.prices))];
	const crafted = item.crafts.filter((c) => c.name !== "tears");
	const sacrifice = item.crafts.find((c) => c.name === "tears");
	if (sacrifice) how.push(el("div", { className: "sub" }, `Sacrifice unicorns ×${num(sacrifice.amount)}`));
	if (crafted.length) how.push(el("div", { className: "sub" }, "Craft: " + crafted.map((c) => `${title(c.name)} ×${num(c.amount)}`).join(" → ")));
	if (item.hunts) how.push(el("div", { className: "sub" }, `Hunt ×${num(item.hunts)}`));
	for (const c of item.capped) {
		const fix = c.raisedBy.length ? ` — raise it with ${c.raisedBy.join(", ")}` : "";
		how.push(el("div", { className: "bad" }, `Storage too small: ${num(c.need)} ${title(c.name)}, cap ${num(c.max)}${fix}`));
	}
	if (item.capped?.length) how.push(planBlock(item, renderItems));
	if (item.missing.length) how.push(el("div", { className: "bad" }, "No steady source of " + item.missing.map(title).join(", ")));

	const effect = [];
	if (item.kittens) effect.push(el("div", {}, `+${item.kittens} kitten${item.kittens > 1 ? "s" : ""}`));
	if (item.rateDelta.length) effect.push(el("div", {}, item.rateDelta.map((d) => `${d.val > 0 ? "+" : ""}${num(d.val)} ${title(d.name)}/s`).join(", ")));
	if (item.capDelta.length) effect.push(el("div", { className: "sub" }, "Storage: " + item.capDelta.map((d) => `+${num(d.val)} ${title(d.name)}`).join(", ")));
	if (item.unlocks.length) effect.push(el("div", { className: "sub" }, "Unlocks " + item.unlocks.join(", ")));
	if (item.starvationRisk) effect.push(el("div", { className: "bad" }, "Winter catnip goes negative"));
	if (item.error) effect.push(el("div", { className: "bad" }, "Could not evaluate"));

	const wait = item.blocked ? "blocked" : duration(item.wait);
	return el("tr", { className: item.blocked ? "blocked" : "" },
		el("td", {},
			el("span", { className: "rank" }, rank ? String(rank) : ""),
			el("strong", {}, item.label),
			item.count ? el("span", { className: "sub" }, ` (${item.count})`) : "",
			el("div", { className: "sub" }, item.group)),
		el("td", {}, ...how),
		el("td", { className: "num" }, wait, item.bottleneck && item.wait > 0 ? el("div", { className: "sub" }, title(item.bottleneck)) : ""),
		el("td", { className: "num" }, duration(item.payback)),
		el("td", {}, ...effect));
}

function planBlock(item, redraw) {
	const plan = plans.get(planKey(item));
	if (!plan) {
		const button = el("button", { className: "small" }, "Plan the unlock");
		button.onclick = async () => {
			button.disabled = true;
			button.textContent = "Planning…";
			await pause();
			try {
				plans.set(planKey(item), structuredClone(engine().unlockPlan(analyzed, item.kind, item.id)));
			} catch (e) {
				console.error(e);
				plans.set(planKey(item), { error: true });
			}
			redraw();
		};
		return el("div", {}, button);
	}
	if (plan.error) return el("div", { className: "bad" }, "Could not plan this one");
	const lines = [];
	if (!plan.solved) lines.push(el("div", { className: "bad" }, `No affordable way to raise ${title(plan.stuck)} storage far enough`));
	else {
		lines.push(el("div", {}, "Buy " + plan.buys.map((b) => `${b.amount} × ${b.label}`).join(", ") + `, then ${plan.label}`));
		lines.push(el("div", { className: "sub" }, "All together: " + list(plan.total)));
		lines.push(el("div", { className: "sub" }, "Storage becomes " + Object.entries(plan.caps).map(([n, v]) => `${num(v)} ${title(n)}`).join(", ")));
		if (plan.crafts.length) lines.push(el("div", { className: "sub" }, "Craft: " + plan.crafts.filter((c) => c.name !== "tears").map((c) => `${title(c.name)} ×${num(c.amount)}`).join(" → ")));
		lines.push(el("div", { className: "sub" }, plan.missing.length ? "Not enough " + plan.missing.map(title).join(", ") : `Wait: ${duration(plan.wait)}${plan.wait > 0 ? " (" + title(plan.bottleneck) + ")" : ""}`));
	}
	return el("div", { className: "plan" }, ...lines);
}

function renderItems() {
	const items = result.items
		.filter((i) => tab === "All" || i.group === tab)
		.filter((i) => $("showBlocked").checked || !i.blocked)
		// infinite payback (storage, unlocks) sorts after real payback, soonest first
		.sort((a, b) => (sortKey(a) === sortKey(b) ? a.wait - b.wait : sortKey(a) - sortKey(b)));
	$("items").replaceChildren(...items.map((item, i) => row(item, isFinite(sortKey(item)) ? i + 1 : 0)));
}

function renderTabs() {
	const groups = ["All", ...new Set(result.items.map((i) => i.group))];
	if (!groups.includes(tab)) tab = "All";
	$("tabs").replaceChildren(...groups.map((g) => {
		const button = el("button", { className: g === tab ? "active" : "" }, g);
		button.onclick = () => { tab = g; renderTabs(); renderItems(); };
		return button;
	}));
}

function renderWeights() {
	const weights = store.weights;
	const produced = Object.entries(result.resources).filter(([, r]) => r.rate > 0);
	$("weights").replaceChildren(...produced.map(([name, r]) => {
		const input = el("input", { type: "number", min: 0, max: 100, step: 0.5, value: weights[name] ?? 1 });
		input.onchange = () => {
			store.weights = { ...store.weights, [name]: Math.max(0, Number(input.value) || 0) };
			run();
		};
		return el("label", {}, el("span", {}, r.title), el("small", {}, num(r.rate) + "/s"), input);
	}));
}

const pct = (v) => +v.toFixed(3);

function leverRow(lever, base) {
	const change = (key, format) => {
		const d = lever.after[key] - base[key];
		return Math.abs(d) < 1e-6 * Math.max(1, base[key]) ? "" : `${d > 0 ? "+" : ""}${format(d)}`;
	};
	const how = [];
	if (lever.free) how.push(el("div", { className: "sub" }, "Free. " + lever.detail));
	else {
		how.push(el("div", {}, list(lever.prices)));
		if (lever.capped.length) how.push(planBlock(lever, renderCrystals));
		else if (lever.missing.length === 1 && lever.missing[0] === "timeCrystal") how.push(el("div", { className: "sub" }, "See time crystals above"));
		else if (lever.blocked) how.push(el("div", { className: "bad" }, "No steady source of " + lever.missing.map((n) => crystals.titles[n] || n).join(", ")));
		else how.push(el("div", { className: "sub" }, "Wait: " + duration(lever.wait)));
	}
	// some changes (breweries) only act during a festival: don't show those as doing nothing
	const cell = (average, festival, format) => {
		const main = change(average, format), extra = change(festival, format);
		return el("td", { className: "num" }, main || "—", extra && extra !== main ? el("div", { className: "sub" }, `Redmoon festival ${extra}`) : "");
	};
	const loopGain = base.loop && lever.after.loop ? lever.after.loop.perHour - base.loop.perHour : 0;
	const crystalPrice = (lever.prices || []).find((p) => p.name === "timeCrystal");
	const loopCell = () => el("td", { className: "num" },
		Math.abs(loopGain) < 1e-6 * base.loop.perHour ? "—" : (loopGain > 0 ? "+" : "") + num(loopGain),
		crystalPrice && loopGain > 0 ? el("div", { className: "sub" }, `earns its TC back in ${duration(crystalPrice.val / loopGain * 3600)}`) : "");
	return el("tr", {},
		el("td", {}, el("strong", {}, lever.label), lever.count ? el("span", { className: "sub" }, ` (${lever.count})`) : ""),
		el("td", {}, ...how),
		cell("returnRound", "returnFestival", pct),
		cell("perHourAverage", "perHourFestival", num),
		base.loop ? loopCell() : "");
}

/* The Redmoon loop as instructions. */
function loopSteps(t, arrive, short) {
	const cal = t.calendar, loop = t.now.loop;
	const limit = t.heat.max - t.heat.perRound;
	const heatWait = Math.max(0, t.heat.now - limit) / t.heat.coolsPerSecond;
	const festivals = Math.ceil(short / loop.perHour * 3600 / cal.secondsPerYear - cal.festivalYears);
	const festival = cal.festivalsPerCycle === 1 ? "Renew the festival each year; it does not run down while you burn."
		: "Keep a festival running; it does not run down while you burn." +
			(short && festivals > 0 ? ` Hold ${festivals} more to last until Resource Retrieval.` : "");
	return [
		arrive,
		...(cal.festivals ? [festival] : []),
		...(t.heat.automated ? [`Turn off Chrono Furnace automation: its free years would take you out of ${cal.redmoonTitle}.`]
			: [`Leave Chrono Furnace automation off: its free years would take you out of ${cal.redmoonTitle}.`]),
		`Each time heat is at ${num(limit)} or below, burn ${cal.yearsPerRound} years (x${cal.yearsPerRound - cal.yearsPerCycle}, then x${cal.yearsPerCycle}). ` +
			`You land on the same ${cal.redmoonTitle} year. ` + (cal.inRedmoon ? `First burn: ${heatWait > 0 ? "in " + duration(heatWait) : "now"}.` : ""),
		"After each burn, trade your unobtainium to the Leviathans and refine new alicorns. If they are away, wait for them."
	];
}

function renderCrystals() {
	const view = $("tcView");
	const t = crystals;
	if (!t.available) {
		view.replaceChildren(el("p", { className: "hint" }, "This save cannot trade with the Leviathans yet."));
		return;
	}
	const now = t.now, cal = t.calendar, loop = now.loop;
	const festive = cal.festivals ? " with a festival" : "";
	const facts = (heading, ...lines) => el("div", { className: "card" }, el("h2", {}, heading), ...lines.map((l) => el("p", {}, l)));

	const cards = [
		facts("Per crystal burned",
			`${now.returnRound.toFixed(3)} come back over a full ${cal.yearsPerRound}-year round${festive}` + (now.returnRound < 1 ? " — you lose TC by burning" : ""),
			...(cal.festivals ? [`${now.returnAverage.toFixed(3)} without a festival`] : []),
			...(now.freeYears ? [`Includes ${num(now.freeYears)} free year per burn from the Chrono Furnace`] : []),
			...(cal.festivals ? [`${now.returnFestival.toFixed(3)} for the ${cal.yearsPerCycle} years of each ${cal.yearsPerRound} burned in ${cal.redmoonTitle} with a festival`] : [])),
		facts("Trading normal production",
			`${num(now.perHourAverage)} TC/hour on average`,
			`${num(now.perHourFestival)} TC/hour in ${cal.redmoonTitle}${festive}`,
			`${now.perTrade.toFixed(3)} TC per trade of ${num(now.tradePrice)} unobtainium`),
		facts("Heat",
			`${num(t.heat.now)} / ${num(t.heat.max)}: ${t.heat.freeBurns} burns without penalty`,
			`Cools enough for ${num(t.heat.burnsPerHour)} burns an hour`)
	];

	if (loop) {
		cards.push(facts(`${cal.redmoonTitle} loop`,
			`About ${num(loop.perHour)} TC/hour, played actively`,
			`Every ${duration(loop.seconds)}, burn ${num(loop.price)} TC and get about ${num(loop.back)} back`));
	}

	const short = t.retrieval ? Math.max(0, t.retrieval.price - t.crystals - t.refine) : 0;
	if (t.retrieval) {
		const gained = loop && t.retrieval.loopAfter ? t.retrieval.loopAfter - loop.perHour : 0;
		cards.push(facts(`Resource Retrieval #${t.retrieval.level}`,
			`Costs ${num(t.retrieval.price)} TC. You have ${num(t.crystals)}, plus ${num(t.refine)} from refining ${num(t.alicorns)} alicorns`,
			short ? `Short ${num(short)} TC: ${loop ? duration(short / loop.perHour * 3600) + " of the loop, " : ""}${duration(short / now.perHourFestival * 3600)} of ${cal.redmoonTitle} trading, ${duration(short / now.perHourAverage * 3600)} of average trading`
				: "You can buy it now",
			`Return per burn afterwards: ${t.retrieval.returnAfter.toFixed(3)}`,
			...(gained > 0 ? [`Adds ${num(gained)} TC/hour to the loop: pays for itself in ${duration(t.retrieval.price / gained * 3600)}`] : []),
			...(loop ? [] : ["Refine last: more Sunspires raise what the alicorns give"])));
	}

	const arrive = cal.inRedmoon ? `You are in ${cal.redmoonTitle} for ${cal.yearsLeft} more year(s).`
		: `Burn ${cal.yearsToRedmoon} years to reach the start of ${cal.redmoonTitle} (now: ${cal.title}).`;
	const steps = loop ? loopSteps(t, arrive, short) : [
		arrive,
		...(cal.festivals ? [`Hold ${cal.festivalsPerCycle} festival(s) there. Festival time does not run down while you burn.`] : []),
		"Trade with the Leviathans before storage fills.",
		`When ${cal.redmoonTitle} ends, burn ${cal.yearsPerRound - cal.yearsPerCycle} years to the next one, waiting for heat if needed.`
	];

	view.replaceChildren(
		t.leviathansHere ? "" : el("p", { className: "bad" }, "The Leviathans are not visiting in this save. Figures assume they are."),
		el("div", { className: "cards" }, ...cards),
		el("h2", {}, loop ? `Routine: loop ${cal.redmoonTitle}` : "Routine"),
		el("ol", {}, ...steps.map((s) => el("li", {}, s))),
		el("h2", {}, "What raises it"),
		el("table", {},
			el("thead", {}, el("tr", {}, el("th", {}, "Change"), el("th", {}, "Price"), el("th", { className: "num" }, "Return per burn"), el("th", { className: "num" }, "Trading TC per hour"), loop ? el("th", { className: "num" }, "Loop TC per hour") : "")),
			el("tbody", { id: "levers" }, ...t.levers.map((l) => leverRow(l, now)))),
		el("p", { className: "hint" }, "Each change is measured on its own against your save. Averages cover all ten calendar cycles. The loop assumes you burn and trade promptly. Trades are random, so these are expected values; they ignore heat penalties and unobtainium lost to full storage."));
}

const HERD = { unicorns: "Unicorns", tears: "Tears", ivory: "Ivory", alicorn: "Alicorns", necrocorn: "Necrocorns", refine: "TC per refine" };

const gain = (lever, key) => (herd.now[key] > 0 ? lever.after[key] / herd.now[key] - 1 : lever.after[key] > 0 ? Infinity : 0);

/* Seconds of production the price is worth, per unit of relative gain: lower is better. */
const herdCost = (lever) => (gain(lever, herdSort) > 1e-9 && !lever.blocked ? lever.effort / gain(lever, herdSort) : Infinity);

function herdRow(lever) {
	const how = [el("div", {}, list(lever.prices))];
	if (lever.capped.length) how.push(planBlock(lever, renderHerd));
	else if (lever.blocked) how.push(el("div", { className: "bad" }, "No steady source of " + lever.missing.map((n) => herd.titles[n] || n).join(", ")));
	else how.push(el("div", { className: "sub" }, lever.wait > 0 ? `Wait: ${duration(lever.wait)} (${herd.titles[lever.bottleneck] || lever.bottleneck})` : "Affordable now"));
	const effects = Object.keys(HERD).map((key) => {
		const g = gain(lever, key);
		if (Math.abs(g) < 1e-6) return "";
		const text = isFinite(g) ? `${g > 0 ? "+" : ""}${+(g * 100).toFixed(2)}%` : "starts";
		return el("div", { className: g < 0 ? "bad" : "" }, `${HERD[key]} ${text}`);
	});
	return el("tr", {},
		el("td", {}, el("strong", {}, lever.label), lever.count ? el("span", { className: "sub" }, ` (${lever.count})`) : ""),
		el("td", {}, ...how),
		el("td", {}, ...effects));
}

function renderHerd() {
	const view = $("uniView");
	const h = herd;
	if (!h.available) {
		view.replaceChildren(el("p", { className: "hint" }, "This save has no unicorns yet."));
		return;
	}
	const facts = (heading, ...lines) => el("div", { className: "card" }, el("h2", {}, heading), ...lines.map((l) => el("p", {}, l)));
	const cards = [
		facts("Unicorns and tears",
			`${num(h.now.unicorns)} unicorns an hour, worth ${num(h.now.tears)} tears`,
			`You have ${num(h.stock.tears)} tears, and unicorns for ${num(h.sacrifice.tears)} more`,
			`One crystal burned: ${num(h.perBurn.unicorns)} unicorns (${num(h.perBurn.tears)} tears)`),
		facts("Ivory",
			`${num(h.now.ivory)} an hour, ${num(h.now.ivoryHunting)} of it from hunting with all catpower`,
			`You have ${num(h.stock.ivory)}`,
			`One crystal burned: ${num(h.perBurn.ivory)}`),
		facts("Alicorns",
			`${num(h.now.alicorn)} an hour`,
			`You have ${num(h.stock.alicorn)}, refinable into ${num(h.sacrifice.crystals)} time crystals`,
			`One crystal burned: ${num(h.perBurn.alicorn)}`),
		facts("Necrocorns",
			h.now.necrocorn > 0 ? `One every ${duration(3600 / h.now.necrocorn)} while you hold none` : "None yet: they need alicorns and a Marker",
			...(h.now.necrocornHeld > 0 && h.now.necrocornHeld !== h.now.necrocorn
				? [`One every ${duration(3600 / h.now.necrocornHeld)} while you keep one in stock, so spend each at once`] : []),
			"Burning time crystals makes none: they only grow while time passes normally")
	];
	const sorter = el("select", { id: "herdSort" }, ...Object.entries(HERD).map(([value, label]) => el("option", { value }, label)));
	sorter.value = herdSort;
	sorter.onchange = () => { herdSort = sorter.value; renderHerd(); };
	const levers = [...h.levers].sort((a, b) => (herdCost(a) === herdCost(b) ? gain(b, herdSort) - gain(a, herdSort) : herdCost(a) - herdCost(b)));
	view.replaceChildren(
		el("div", { className: "cards" }, ...cards),
		el("div", { className: "row" }, el("h2", {}, "What raises it"), el("label", {}, "Best value for ", sorter)),
		el("table", {},
			el("thead", {}, el("tr", {}, el("th", {}, "Buy"), el("th", {}, "Price"), el("th", {}, "Gain per hour"))),
			el("tbody", { id: "herd" }, ...levers.map(herdRow))),
		el("p", { className: "hint" }, "Sorted by gain for the production its price costs. Each purchase is measured alone against your save, in the current season and cycle. Random events count at their average; trading is not counted."));
}

const CREED = { crystals: "TC", necrocorn: "Necrocorns", relic: "Relics", unicorns: "Unicorns", ivory: "Ivory", alicorn: "Alicorns" };
const PAID_IN = {
	necrocorn: "Paid in necrocorns", relic: "Paid in relics", ivory: "Paid in ivory",
	unobtainium: "Paid in unobtainium", faith: "Paid in faith", other: "Other"
};

function creedRow(item, best) {
	const how = [el("div", {}, list(item.prices))];
	if (item.capped.length) how.push(planBlock(item, renderCreed));
	else if (item.missing.length) how.push(el("div", { className: "bad" }, "No steady source of " + item.missing.map((n) => creed.titles[n] || n).join(", ")));
	else how.push(el("div", { className: "sub" }, item.wait > 0 ? `Wait: ${duration(item.wait)} (${creed.titles[item.bottleneck] || item.bottleneck})` : "Affordable now"));
	const effects = Object.keys(CREED).map((key) => {
		const was = creed.now[key], is = item.after[key], g = was > 0 ? is / was - 1 : is > 0 ? Infinity : 0;
		if (Math.abs(g) < 5e-5) return "";
		return el("div", { className: g < 0 ? "bad" : "" }, `${CREED[key]} ${isFinite(g) ? `${g > 0 ? "+" : ""}${+(g * 100).toFixed(2)}%` : "starts"}`);
	});
	return el("tr", {},
		el("td", {}, el("strong", {}, item.label), item.count ? el("span", { className: "sub" }, ` (${item.count})`) : "", best ? el("div", { className: "sub" }, "Best use") : ""),
		el("td", {}, ...how),
		el("td", {}, ...(effects.some(Boolean) ? effects : ["—"])),
		el("td", { className: "num" }, item.day > 0.05 ? "+" + num(item.day) : "—"));
}

function renderCreed() {
	const view = $("relView");
	const c = creed;
	if (!c.available) {
		view.replaceChildren(el("p", { className: "hint" }, "This save has no religion upgrades yet."));
		return;
	}
	const facts = (heading, ...lines) => el("div", { className: "card" }, el("h2", {}, heading), ...lines.filter(Boolean).map((l) => el("p", {}, l)));
	const percent = (v) => `${v > 0 ? "+" : ""}${+(v * 100).toFixed(1)}%`;
	const cards = [];
	if (c.now.necrocorn > 0) {
		const m = c.markers;
		cards.push(facts("Necrocorns and Markers",
			`One necrocorn every ${duration(3600 / c.now.necrocorn)} of normal play. Burned years make none.`,
			c.necrocorns.worth > 0 && `Feed each to the Leviathans at once: it adds ${num(c.necrocorns.worth)} TC/hour for good, and holding one slows the next`,
			m && m.count > 0 && `Buy ${m.count} Marker${m.count > 1 ? "s" : ""}: each earns back its unobtainium within ${m.within}h of play. Then one necrocorn every ${duration(3600 / m.necrocorn)}, for ${num(m.unobtainium)} unobtainium`,
			m && `The next Marker pays back in ${duration(m.next.payback * 3600)}`));
	}
	if (c.now.relic > 0) {
		const p = c.pyramids, h = c.hashrate;
		cards.push(facts("Relics",
			`${num(c.now.relic)} an hour from space beacons. Burned years make none; trades add a few more`,
			p && p.count > 0 && `Buy ${p.count} Black Pyramid${p.count > 1 ? "s" : ""}: ${num(p.relic)} relics an hour (${percent(p.relic / c.now.relic - 1)}) for ${num(p.unobtainium)} unobtainium and ${num(p.sorrow)} sorrow. Refill sorrow between them by trading with the Leviathans or refining tears`,
			p && p.stop && `${p.count ? "After that" : "The next Black Pyramid"} needs more ${c.titles[p.stop]} than you can hold`,
			h && `Hashrate level ${h.level} in ${duration(h.seconds)} of normal play: ${percent(h.gain)} relics`));
	}
	const i = c.ivory;
	if (i.perHour > 0) {
		cards.push(facts("Ivory",
			`${num(i.perHour)} an hour, if you hunt with all catpower`,
			i.perRound > 0 && `Burning ${i.years} years brings ${num(i.perRound)}` + (i.perHunt > 0 ? `, as much as ${num(i.perRound / i.perHunt)} hunts with full catpower` : "")));
	}
	const f = c.faith;
	if (f) {
		const a = f.adore, t = f.transcend;
		cards.push(facts("Faith",
			isFinite(f.barSeconds) && `Faith fills in ${duration(f.barSeconds)}: praise before it is full`,
			`${a.worth ? "Adore now" : "Do not adore yet"}: praise becomes ${percent(a.praise).replace("+", "")} stronger, and until worship is back unicorns change by ${percent(a.unicorns)}, ivory by ${percent(a.ivory)}`,
			t && (t.ready ? `Transcend now: tier ${f.tier + 1} is ready` : `Transcendence tier ${f.tier + 1}: ${(t.progress * 100).toFixed(1)}% there`)));
	}
	view.replaceChildren(
		el("div", { className: "cards" }, ...cards),
		...c.groups.flatMap((g) => [
			el("h2", {}, PAID_IN[g.currency]),
			el("table", { className: "creed" },
				el("thead", {}, el("tr", {}, el("th", {}, "Buy"), el("th", {}, "Price"), el("th", {}, "Gain per hour"), el("th", { className: "num" }, "TC over 24h"))),
				el("tbody", {}, ...g.items.map((item, n) => creedRow(item, n === 0 && g.items.length > 1 && item.day > 0.05 && g.currency !== "unobtainium"))))]),
		el("p", { className: "hint" }, "Within a table, the best gain in time crystals for its price comes first, then the best gain in unicorns. "
			+ "TC over 24h is a day of active play, counting extra necrocorns fed to the Leviathans, before the price. Each upgrade is measured alone against your save; — means it changes none of these, only things like storage or crafting."));
}

const VIEWS = {
	buy: { button: "viewBuy", panel: "buyView" },
	tc: { button: "viewTc", panel: "tcView", call: "timeCrystals", get: () => crystals, set: (v) => { crystals = v; }, render: renderCrystals },
	uni: { button: "viewUni", panel: "uniView", call: "unicorns", get: () => herd, set: (v) => { herd = v; }, render: renderHerd },
	rel: { button: "viewRel", panel: "relView", call: "religion", get: () => creed, set: (v) => { creed = v; }, render: renderCreed }
};
let currentView = "buy";

async function showView(name) {
	currentView = name;
	for (const [key, v] of Object.entries(VIEWS)) {
		$(v.button).className = key === name ? "active" : "";
		$(v.panel).hidden = key !== name;
	}
	const view = VIEWS[name];
	if (!view.call) return;
	if (!view.get()) {
		$(view.panel).replaceChildren(el("p", { className: "hint" }, "Measuring…"));
		await pause();
		try {
			view.set(structuredClone(engine()[view.call](analyzed)));
		} catch (e) {
			console.error(e);
			$(view.panel).replaceChildren(el("p", { className: "bad" }, "Could not evaluate this view for this save."));
			return;
		}
	}
	view.render();
}

async function run() {
	const raw = $("save").value.replace(/\s/g, "");
	if (!raw) return;
	$("error").textContent = "";
	$("run").disabled = true;
	$("run").textContent = "Analyzing…";
	await pause();
	try {
		// structured copy out of the frame, so nothing keeps referencing engine objects
		result = structuredClone(engine().analyze(raw, { weights: store.weights }));
		analyzed = raw;
		crystals = null;
		herd = null;
		creed = null;
		plans.clear();
		store.save = raw;
		const s = result.summary;
		$("summary").textContent = `Year ${s.year} · ${s.kittens}/${s.maxKittens} kittens · ${result.items.length} purchases evaluated`;
		$("results").hidden = false;
		renderWeights();
		renderTabs();
		renderItems();
		showView(currentView);
	} catch (e) {
		console.error(e);
		$("error").textContent = "Could not read that save. Make sure you pasted the whole export.";
	}
	$("run").disabled = false;
	$("run").textContent = "Analyze";
}

async function init() {
	const frame = $("engine");
	if (!frame.contentWindow.kgopt) await new Promise((r) => frame.addEventListener("load", r, { once: true }));
	try {
		await frame.contentWindow.kgopt.ready;
	} catch (e) {
		console.error(e);
		$("run").textContent = "Engine failed to load";
		$("error").textContent = "Run `npm run setup`, then reload.";
		return;
	}
	$("run").disabled = false;
	$("run").textContent = "Analyze";
	$("save").value = store.save;
	if (store.save) run();
}

$("run").onclick = run;
$("viewBuy").onclick = () => showView("buy");
$("viewTc").onclick = () => showView("tc");
$("viewUni").onclick = () => showView("uni");
$("viewRel").onclick = () => showView("rel");
$("showBlocked").onchange = renderItems;
$("sort").onchange = renderItems;
$("file").onchange = async (e) => {
	const file = e.target.files[0];
	if (!file) return;
	$("save").value = (await file.text()).trim();
	e.target.value = "";
	run();
};
init();
