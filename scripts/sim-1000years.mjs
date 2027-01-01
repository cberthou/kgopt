// Harness for simulating a first 1000 Years run. See docs/1000years/strategy-1000years.md.
//   node scripts/sim-1000years.mjs <exported-save.txt> [game-hours] [name=value ...]
// Options are the keys of DEFAULTS below, e.g. crystals=13000 blazars=7 furnaces=12 seed=3 trace=300.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";

const DEFAULTS = {
	crystals: 0, // time crystals at the start of the run; 0 keeps the save's own
	blazars: 0, // Blazar level; 0 keeps the save's own
	obelisk: 0, singularity: 0, nexus: 0,
	seed: 1, // the game's random numbers
	clicks: 10, // gather catnip clicks per second, only until the first hut
	actions: 2, // every other button press per second (buy, craft-all, hunt, praise)
	fugit: 1, // run Tempus Fugit while there is temporal flux
	spend: 0.5, // share of a stock one ordinary building may take
	jobEvery: 10, // seconds between job changes
	priests: 0.35, // share of kittens praying until Solar Revolution
	later: 0.05, // share praying afterwards
	workshops: 60, smelters: 60, temples: 20, // building limits
	stages: 60, // amphitheatre limit
	culture: 1, // 1: amphitheatres go before everything else until Theology
	firstTemples: 0, // temples to build before Theology takes the manuscripts
	tradition: 1, // 1: adopt Tradition (cheaper manuscripts)
	compendia: 1, // turn spare science into compendia
	furnaces: 17, // Chrono Furnaces to build
	batch: 5, // years to burn at a time while staying under the heat limit
	keep: 0, // crystals not to spend on burning past the heat limit
	overheat: 1, // 0: never burn past the heat limit
	trace: 0, // log the state every this many game seconds
	path: 0, // 1: list every purchase, job change, praise, refine and burn with its time
	wall: 280, // stop after this many real seconds
};
const [file, hours = "0.1", ...rest] = process.argv.slice(2);
const options = {...DEFAULTS};
for (const arg of rest) {
	const [key, value] = arg.split("=");
	if (!(key in DEFAULTS) || !isFinite(Number(value))) throw new Error("unknown option " + arg);
	options[key] = Number(value);
}
if (!file) throw new Error("usage: node scripts/sim-1000years.mjs <exported-save.txt> [game-hours]");
const raw = readFileSync(file, "utf8").trim();

const server = await serve(0);
const browser = await chromium.launch({channel: process.env.KG_BROWSER || undefined});
try {
	const page = await browser.newPage();
	await page.goto("http://127.0.0.1:" + server.address().port);
	await page.waitForFunction(() => document.querySelector("#run").textContent === "Analyze");
	const out = await page.evaluate(([raw, hours, P]) => {
		const win = document.querySelector("#engine").contentWindow;
		const core = win.kgcore, game = win.gamePage;
		win.console.log = () => {};
		core.loadSave(raw);
		core.settle();

		// Enter the challenge: the same steps as "Apply Pending Changes", on this copy only.
		const challenges = game.challenges;
		challenges.getChallenge("1000Years").pending = true;
		challenges.onRunReset();
		challenges.reserves.calculateReserves(false);
		game.bld.get("chronosphere").val = game.bld.get("chronosphere").on = 0;
		let start = game._resetInternal();
		start = start.saveData || start;
		if (P.crystals) { start.resources.find((r) => r.name === "timeCrystal").value = P.crystals; }
		if (P.blazars) { start.religion.tu.find((t) => t.name === "blazar").val = start.religion.tu.find((t) => t.name === "blazar").on = P.blazars; }
		for (const [key, name] of [["obelisk", "blackObelisk"], ["singularity", "singularity"], ["nexus", "blackNexus"]]) { if (P[key]) { const t = start.religion.tu.find((x) => x.name === name); t.val = t.on = P[key]; } }
		let state = P.seed * 2654435761 >>> 0; // mulberry32, so that a run can be repeated
		win.Math.random = () => {
			state = state + 0x6D2B79F5 | 0;
			let t = Math.imul(state ^ state >>> 15, 1 | state);
			t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
		core.loadSave(JSON.stringify(start));
		core.settle(); // required: without it, caps left over from the old run stay in place

		game.msg = () => ({});
		game.ui.render = game.ui.update = () => {};
		game.ticksBeforeSave = 1e12;

		const res = (name) => game.resPool.get(name);
		const tech = (name) => game.science.get(name).researched;
		const challenge = () => challenges.getChallenge("1000Years");

		const breakpoints = [
			["B1 first Hut (Iron Will ends)", () => !game.ironWill],
			["B2 Construction and Currency", () => tech("construction") && tech("currency")],
			["B3 Solar Revolution", () => game.religion.getRU("solarRevolution").on > 0],
			["B4 Physics (blueprints)", () => tech("physics")],
			["B5 Ziggurat and 47 relics", () => game.bld.get("ziggurat").on > 0 && res("relic").value >= 47],
			["B6 Tachyon Theory", () => tech("tachyonTheory")],
			["B7 Chronoforge", () => game.workshop.get("chronoforge").researched],
			["B8 five Chrono Furnaces", () => game.time.getCFU("blastFurnace").on >= 5],
			["B9 year 1000, challenge done", () => challenge().researched],
			["B10 reserves claimed", () => challenge().researched && !challenges.reserves.reservesExist()],
		];
		const reached = {};
		const snapshot = () => ({
			year: game.calendar.year, kittens: game.village.getKittens(),
			science: Math.round(res("science").value), scienceCap: Math.round(res("science").maxValue),
			crystals: Math.round(res("timeCrystal").value), relics: Math.round(res("relic").value),
			void: res("void").value, heat: Math.round(game.time.heat),
		});

		game.opts.noConfirm = true;
		const V = (name) => res(name).value;
		const ui = win.com.nuclearunicorn.game.ui, classes = win.classes;
		const controllers = {
			building: new classes.ui.btn.BuildingBtnModernController(game),
			tech: new ui.TechButtonController(game),
			upgrade: new ui.UpgradeButtonController(game),
			policy: new win.classes.ui.PolicyBtnController(game),
			religion: new ui.ReligionBtnController(game),
			chronoforge: new classes.ui.time.ChronoforgeBtnController(game),
		};
		const shatter = new classes.ui.time.ShatterTCBtnController(game);
		const refine = new classes.ui.religion.TransformBtnController(game, {
			gainMultiplier: () => 1 + game.getEffect("relicRefineRatio") * game.religion.getZU("blackPyramid").getEffectiveValue(game),
			gainedResource: "relic", applyAtGain: () => {}, logTextID: "religion.refineTCsBtn.refine.msg", logfilterID: "tcRefine",
		});
		const count = (id) => game.bld.get(id).val;
		const log = [];
		const actionLog = {};
		const purchases = [];
		const note = (kind, id, n) => { if (P.path) { purchases.push([second, kind, id, n]); } };
		let tokens = 0, second = 0;
		const act = (kind) => { tokens--; actionLog[kind] = (actionLog[kind] || 0) + 1; };

		const model = (kind, id) => controllers[kind].fetchModel(kind === "building" ? {key: id, building: id} : {id});
		const recipe = (name) => {
			const craft = game.workshop.getCraft(name);
			return craft && (name === "wood" || craft.unlocked && count("workshop") > 0) ? craft : null;
		};
		const make = (name, batches) => {
			if (name === "wood" && !count("workshop")) { // the refine button on the bonfire page: x1 and x100
				const price = game.workshop.getCraftPrice(game.workshop.getCraft("wood"))[0].val * batches;
				if (V("catnip") < price) { return false; }
				game.resPool.addResEvent("catnip", -price);
				game.resPool.addResEvent("wood", batches * output("wood"));
				tokens -= Math.floor(batches / 100) + Math.min(batches % 100, 5) - 1;
			} else if (!game.workshop.craft(name, batches, true)) { return false; }
			act("craft");
			return true;
		};
		const output = (name) => 1 + game.getResCraftRatio(name);

		/* The crafts that turn stocks into these prices, or null if they do not reach. limit(name) is what may be spent. */
		const plan = (prices, limit) => {
			const used = {}, crafts = [];
			const need = (name, qty) => {
				const free = Math.max(0, limit(name) - (used[name] || 0));
				if (free >= qty) { used[name] = (used[name] || 0) + qty; return true; }
				const craft = recipe(name);
				if (!craft) { return false; }
				used[name] = (used[name] || 0) + free;
				const batches = Math.ceil((qty - free) / output(name));
				if (!game.workshop.getCraftPrice(craft).every((p) => need(p.name, p.val * batches))) { return false; }
				crafts.push([name, batches]);
				return true;
			};
			return prices.every((p) => need(p.name, p.val)) ? crafts : null;
		};
		/* Raw resources still missing for these prices. */
		const missing = (prices, out) => {
			const stock = {};
			const need = (name, qty) => {
				if (!(name in stock)) { stock[name] = V(name); }
				const taken = Math.min(stock[name], qty);
				stock[name] -= taken;
				qty -= taken;
				if (qty <= 0) { return; }
				const craft = name !== "wood" && recipe(name);
				if (craft) { game.workshop.getCraftPrice(craft).forEach((p) => need(p.name, p.val * qty / output(name))); }
				else { out[name] = (out[name] || 0) + qty; }
			};
			prices.forEach((p) => need(p.name, p.val));
			return out;
		};
		const tryBuy = (kind, id, limit) => {
			if (tokens < 1) { return false; }
			const m = model(kind, id);
			if (!m.visible) { return false; }
			const crafts = plan(m.prices, limit);
			if (!crafts) { return false; }
			for (const [name, batches] of crafts) {
				if (!make(name, batches)) { return false; }
			}
			const bought = controllers[kind].buyItem(model(kind, id), {}).itemBought;
			if (bought) { act(kind); const meta = model(kind, id).metadata; note(kind, id, meta.val || 1); }
			return bought;
		};

		/* A building shows up once part of its price is in stock: craft that part. */
		const reveal = (id, limit = V) => {
			const meta = game.bld.get(id);
			if (meta.unlocked) { return true; }
			if (!meta.unlockable && !meta.defaultUnlockable) { return false; }
			const part = game.bld.getPrices(id).map((p) => ({name: p.name, val: p.val * 0.35}));
			for (const [name, batches] of plan(part, limit) || []) { if (tokens < 1 || !make(name, batches)) { return false; } }
			return false;
		};

		const techs = ["calendar", "agriculture", "mining", "archery", "metal", "animal", "math", "construction", "civil", "engineering",
			"currency", "writing", "philosophy", "theology", "astronomy", "navigation", "physics", "tachyonTheory"];
		const upgrades = ["mineralHoes", "mineralAxes", "ironHoes", "ironAxes", "bolas", "goldOre", "stoneBarns", "reinforcedBarns", "huntingArmor",
			"compositeBow", "advancedRefinement", "celestialMechanics", "reinforcedSaw", "coalFurnace", "ironwood", "crossbow"];
		const limits = {
			field: 60, library: 150, academy: 150, observatory: 200, hut: 60, logHouse: 150, barn: 30, warehouse: 40, mine: 60, smelter: P.smelters,
			lumberMill: 50, workshop: P.workshops, aqueduct: 40, pasture: 20, temple: P.temples, amphitheatre: P.stages, tradepost: 0, ziggurat: 1,
		};
		const order = ["hut", "logHouse", "library", "academy", "observatory", "field", "mine", "smelter", "workshop", "lumberMill", "barn", "warehouse",
			"temple", "amphitheatre", "aqueduct", "pasture"];
		const enlightened = () => game.religion.getRU("solarRevolution").on > 0;
		const jobOf = {wood: "woodcutter", minerals: "miner", science: "scholar", manpower: "hunter", faith: "priest", catnip: "farmer"};

		/* Stocks to keep for the next step on the way to the Chronoforge. */
		let goal = null;
		const nextGoal = () => {
			const name = techs.find((t) => !tech(t));
			if (tech("theology") && !enlightened()) { return {kind: "religion", id: "solarRevolution", prices: [{name: "gold", val: 500}, {name: "faith", val: 750}]}; }
			if (tech("physics") && !count("ziggurat")) { return {kind: "building", id: "ziggurat", prices: game.bld.getPrices("ziggurat")}; }
			if (name) { return {kind: "tech", id: name, prices: model("tech", name).prices}; }
			if (!game.workshop.get("chronoforge").researched) { return {kind: "upgrade", id: "chronoforge", prices: model("upgrade", "chronoforge").prices}; }
			return null;
		};

		const assignJobs = () => {
			const total = game.village.getKittens();
			if (!total) { return; }
			const unlocked = (job) => game.village.getJob(job).unlocked;
			const want = goal ? missing(goal.prices, {}) : {};
			if (goal && goal.kind === "tech" && goal.prices[0].name === "science") {
				const gap = goal.prices[0].val - res("science").maxValue;
				if (gap > 0) { want.science = 0; } // storage is the limit: the buildings below decide
			}
			for (const id of order) {
				if (game.bld.get(id).unlocked && count(id) < limits[id]) { missing(game.bld.getPrices(id), want); }
			}
			want.minerals = (want.minerals || 0) + 3 * (want.iron || 0) + (want.gold ? 200 : 0);
			want.wood = (want.wood || 0) + (want.iron || 0);
			want.manpower = (want.manpower || 0) + (want.furs || 0) / (40 + 32.5 * game.getEffect("hunterRatio")) * 100;
			delete want.faith;
			const share = {};
			let sum = 0;
			for (const name of ["wood", "minerals", "science", "manpower"]) {
				const job = jobOf[name];
				if (!unlocked(job)) { continue; }
				const r = res(name);
				let work = (want[name] || 0) / game.village.getJob(job).modifiers[name];
				if (r.maxValue && r.value > 0.95 * r.maxValue) { work = 0; }
				share[job] = work;
				sum += work;
			}
			const target = {};
			let left = total;
			const catnip = game.getResourcePerTick("catnip", true) * 5;
			const farmers = game.village.getJob("farmer").value;
			if (unlocked("farmer")) {
				const lasts = catnip < 0 ? V("catnip") / -catnip : Infinity;
				target.farmer = lasts < 240 ? farmers + Math.ceil(total * 0.1) : catnip > 0 && V("catnip") > 0.3 * res("catnip").maxValue ? farmers - Math.ceil(total * 0.05) : farmers;
				target.farmer = Math.max(0, Math.min(total, target.farmer));
				left -= target.farmer;
			}
			if (unlocked("priest")) {
				target.priest = Math.min(left, Math.round(total * (enlightened() ? P.later : P.priests)));
				left -= target.priest;
			}
			const jobs = Object.keys(share), rest = left;
			jobs.forEach((job) => {
				const even = 0.4 / jobs.length;
				target[job] = Math.min(left, Math.round(rest * (sum ? even + 0.6 * share[job] / sum : 1 / jobs.length)));
				left -= target[job];
			});
			if (jobs.length) { target[jobs[0]] += left; }
			for (const job in target) {
				const extra = game.village.getJob(job).value - target[job];
				if (extra > 0) { game.village.sim.removeJob(job, extra); }
			}
			note("jobs", target, total);
			for (const job in target) {
				const short = target[job] - game.village.getJob(job).value;
				if (short > 0) { game.village.assignJob({name: job}, short); }
			}
		};

		const burnModel = {enabled: true, options: {prices: [{name: "timeCrystal", val: 1}]}};
		const burnPrice = (n) => shatter.getPricesMultiple(burnModel, n);
		const burn = (n) => { shatter.doShatterAmt(burnModel, n); act("burn"); note("burn", "year " + game.calendar.year, n); };

		/* One second of play. */
		let lastPraise = -1e9;
		const policy = () => {
			second++;
			tokens = Math.min(tokens + P.actions, 10 * P.actions);
			if (P.trace && second % P.trace === 0) {
				const r = (n) => Math.round(V(n)) + "/" + Math.round(res(n).maxValue);
				log.push([(second / 3600).toFixed(2) + "h y" + game.calendar.year, "goal " + (goal && goal.id), "kit " + game.village.getKittens() + "/" + game.village.maxKittens,
					"SR " + game.religion.getSolarRevolutionRatio().toFixed(1), ...["catnip", "wood", "minerals", "iron", "gold", "science", "manpower", "culture", "faith"].map((n) => n + " " + r(n)),
					"furs " + Math.round(V("furs")), "man " + Math.round(V("manuscript")), "comp " + Math.round(V("compedium")),
					"[" + game.village.jobs.filter((j) => j.value).map((j) => j.name + j.value).join(" ") + "]",
					"{" + game.bld.buildingsData.filter((b) => b.val).map((b) => b.name + b.val).join(" ") + "}"].join(" "));
			}

			// opening: click catnip, plant, refine wood for the first hut
			if (game.ironWill) {
				for (let i = 0; i < P.clicks; i++) { game.bld.gatherCatnip(); }
				if (count("field") < 8) { tryBuy("building", "field", V); }
				else if (reveal("hut")) { tryBuy("building", "hut", V); }
				return;
			}

			if (P.fugit && tech("calendar") && !game.time.isAccelerated && V("temporalFlux") > 0) { game.time.isAccelerated = true; act("fugit"); }
			goal = nextGoal();
			if (second % P.jobEvery === 0) { assignJobs(); }

			// faith: any praise opens Solar Revolution, then save for it, then praise often
			const faith = V("faith");
			if (game.religion.faith < 1000 ? faith >= 1 : enlightened() && second - lastPraise >= 15) {
				const temple = count("temple") > 0 && enlightened();
				if (temple && game.religion.getSolarRevolutionRatio() > 5 && ["scholasticism", "solarchant", "goldenSpire"].some((id) => game.religion.getRU(id).val < 3 && tryBuy("religion", id, V))) { return; }
				const saving = temple && game.religion.getSolarRevolutionRatio() > 30 && faith < 0.9 * res("faith").maxValue;
				if (!saving) { note("praise", "faith", Math.round(faith)); game.religion.praise(); lastPraise = second; act("praise"); }
			}

			// the way to the goal comes first
			if (goal) {
				const relics = (goal.prices.find((p) => p.name === "relic") || {val: 0}).val;
				if (relics > V("relic") && count("ziggurat") && V("relic") < 47) { refine.transformFixed({prices: [{name: "timeCrystal", val: 25}]}, 2); act("refine"); }
				if (goal.kind !== "building" || reveal(goal.id)) { tryBuy(goal.kind, goal.id, V); }
			}
			if (game.workshop.get("chronoforge").researched) { forge(); }

			const reserve = {};
			if (goal) {
				goal.prices.forEach((p) => { reserve[p.name] = p.val; });
				const crafts = missing(goal.prices, {});
				if (crafts.gold) { reserve.gold = 500; }
			}
			const storage = goal && goal.prices.some((p) => res(p.name).maxValue && p.val > res(p.name).maxValue);
			if (storage) { delete reserve.science; }
			const free = (share) => (name) => {
				const r = res(name);
				const full = r.maxValue && r.value > 0.9 * r.maxValue ? 1 : share;
				return Math.min(r.value * full, r.value - (reserve[name] || 0));
			};
			for (const id of upgrades) {
				const u = game.workshop.get(id);
				if (u.unlocked && !u.researched && count("workshop") > 0) {
					const price = (u.prices.find((p) => p.name === "science") || {val: 0}).val;
					tryBuy("upgrade", id, (name) => name === "science" && price < 0.35 * V("science") ? V(name) : free(0.9)(name));
				}
			}
			const early = !tech("theology");
			if (P.tradition && tech("writing") && !game.science.getPolicy("tradition").researched) { tryBuy("policy", "tradition", V); }
			if (early && count("temple") < P.firstTemples) { tryBuy("building", "temple", V); }
			for (const id of P.culture && early ? ["amphitheatre", ...order] : order) {
				if (tokens < 1) { break; }
				if (count(id) >= limits[id] || !reveal(id, free(P.spend))) { continue; }
				const science = id === "library" || id === "academy" || id === "observatory";
				tryBuy("building", id, free(science && storage || P.culture && early && id === "amphitheatre" || id === "hut" || id === "logHouse" ? 1 : P.spend));
			}

			// hunt, and craft what would overflow
			if (V("manpower") >= Math.min(500, 0.8 * res("manpower").maxValue) && tokens >= 1) { game.village.huntAll(); act("hunt"); }
			const spill = (from, to) => {
				const r = res(from), craft = recipe(to);
				if (tokens < 1 || !craft || r.value < 0.95 * r.maxValue) { return; }
				const prices = game.workshop.getCraftPrice(craft);
				const batches = Math.floor(Math.min(...prices.map((p) => V(p.name) * (p.name === from ? 0.3 : 0.8) / p.val)));
				if (batches >= 1) { make(to, batches); }
			};
			if (tech("writing") && V("furs") > 175 * 20) { const n = Math.floor(V("furs") * 0.5 / 175); if (tokens >= 1 && recipe("parchment")) { make("parchment", n); } }
			spill("catnip", "wood");
			spill("wood", "beam");
			spill("minerals", "slab");
			spill("iron", "plate");
			spill("culture", "manuscript");
			if (P.compendia && (!goal || storage)) { spill("science", "compedium"); }
		};

		const forge = () => {
			const furnaces = game.time.getCFU("blastFurnace");
			while (furnaces.val < P.furnaces && tokens >= 1) {
				const relics = model("chronoforge", "blastFurnace").prices.find((p) => p.name === "relic").val;
				if (relics > V("relic")) { refine.transformFixed({prices: [{name: "timeCrystal", val: 25}]}, Math.ceil((relics - V("relic")) / 26)); act("refine"); }
				if (!tryBuy("chronoforge", "blastFurnace", V)) { break; }
			}
			if (challenge().researched) {
				if (challenges.reserves.reservesExist()) { challenges.reserves.addReserves(); act("claim"); }
				return;
			}
			if (furnaces.val < P.furnaces) { return; }
			const togo = 1000 - game.calendar.year;
			if (P.overheat && burnPrice(togo).timeCrystal <= V("timeCrystal") - P.keep) { spree = {years: togo, crystals: burnPrice(togo).timeCrystal, void: burnPrice(togo).void}; burn(togo); return; }
			const room = Math.floor((game.getEffect("heatMax") - game.time.heat) / 10);
			if (room >= Math.min(P.batch, togo) && V("timeCrystal") >= room) { burn(Math.min(room, togo)); }
		};
		let spree = null;

		const initial = snapshot();
		const total = Math.round(hours * 3600 * game.ticksPerSecond);
		const began = performance.now();
		let tick = 0;
		for (; tick < total && performance.now() - began < P.wall * 1000 && !("B10 reserves claimed" in reached); tick++) {
			game.update();
			game.calendar.tick();
			game.ticks++; // Tempus Fugit runs on this
			if (tick % game.ticksPerSecond === 0) {
				policy();
				for (const [name, done] of breakpoints) {
					if (!(name in reached) && done()) {
						reached[name] = { hours: tick / game.ticksPerSecond / 3600, ...snapshot() };
					}
				}
			}
		}

		// cumulative research needed to open the path up to Physics
		const parent = {};
		for (const t of game.science.techs) {
			for (const child of (t.unlocks && t.unlocks.tech) || []) { parent[child] = parent[child] || t.name; }
		}
		const path = new Set();
		for (let name of ["mining", "metal", "construction", "currency", "theology", "physics"]) {
			for (; name && !tech(name); name = parent[name]) { path.add(name); }
		}
		const research = {};
		for (const name of path) {
			for (const p of game.science.get(name).prices) { research[p.name] = (research[p.name] || 0) + p.val; }
		}

		return {
			options: P, initial, reached, final: snapshot(), lastBurn: spree, actions: actionLog, path: purchases, log, simulatedHours: tick / game.ticksPerSecond / 3600,
			ticksPerSecondWallClock: Math.round(tick / ((performance.now() - began) / 1000)),
			pathToPhysics: [...path], research,
		};
	}, [raw, Number(hours), options]);
	console.log(JSON.stringify(out, null, 2));
} finally {
	await browser.close();
	server.close();
}
