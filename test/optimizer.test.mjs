import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { serve } from "../scripts/serve.mjs";

// upstream's own test fixture: a real late-game save
const lateGame = createRequire(import.meta.url)("../vendor/kittensgame/test/res/save.js");
let server, browser, page, url;
const external = [];

before(async () => {
	server = await serve(0);
	url = "http://127.0.0.1:" + server.address().port;
	browser = await chromium.launch({channel: process.env.KG_BROWSER || undefined});
	page = await browser.newPage();
	page.on("request", (r) => { if (!r.url().startsWith(url)) external.push(r.url()); });
	await page.goto(url);
	await page.waitForFunction(() => document.querySelector("#run").textContent === "Analyze");
});

after(async () => {
	// no browser if the launch failed; the server must still close or the run hangs
	await browser?.close();
	server.close();
});

const analyze = (raw) => page.evaluate((r) => structuredClone(document.querySelector("#engine").contentWindow.kgopt.analyze(r, {})), raw);

/* Build an early-game save with the engine itself. */
const analyzeFresh = async (raw) => {
	await page.reload();
	await page.waitForFunction(() => document.querySelector("#run").textContent !== "Loading engine…");
	return analyze(raw);
};

const earlySave = () => page.evaluate(() => {
	const game = document.querySelector("#engine").contentWindow.gamePage;
	game.resetState();
	game.bld.get("field").val = game.bld.get("field").on = 10;
	game.bld.get("hut").val = game.bld.get("hut").on = 1;
	game.bld.get("field").unlocked = game.bld.get("hut").unlocked = true;
	game.resPool.get("catnip").value = 50;
	return JSON.stringify(game.save());
});

test("early game: prices, waits and gains come from the engine", async () => {
	const { items, resources } = await analyze(await earlySave());
	const field = items.find((i) => i.id === "field");
	// 10 catnip * 1.12^10, the game's own field price
	assert.ok(Math.abs(field.prices[0].val - 10 * 1.12 ** 10) < 0.01);
	assert.equal(field.wait, 0);
	assert.ok(resources.catnip.rate > 0);
	assert.ok(field.rateDelta.find((d) => d.name === "catnip").val > 0);
	assert.ok(isFinite(field.payback) && field.payback > 0);
});

test("late game: every purchase is evaluated", async () => {
	const { items } = await analyze(lateGame);
	assert.ok(items.length > 30, "items: " + items.length);
	assert.deepEqual(items.filter((i) => i.error).map((i) => i.id), []);
	assert.ok(items.some((i) => isFinite(i.payback) && !i.blocked));
	// storage buildings must not appear to change production
	assert.deepEqual(items.find((i) => i.id === "barn").rateDelta, []);
	assert.deepEqual(items.find((i) => i.id === "warehouse").rateDelta, []);
	// research that rewrites building effects must not leak into later evaluations
	const temporalBattery = items.find((i) => i.id === "temporalBattery");
	assert.deepEqual(temporalBattery.rateDelta, []);
});

test("late game: stock above the cap is spendable, tears come from unicorns", async () => {
	const { items, resources } = await analyze(lateGame);
	for (const item of items) {
		for (const cap of item.capped) assert.ok(cap.need > resources[cap.name].value, item.id + " is affordable from stock");
	}
	const tomb = items.find((i) => i.id === "unicornTomb");
	assert.ok(isFinite(tomb.payback));
});

test("rates, caps and happiness match the game running its own ticks", async () => {
	for (const raw of [await earlySave(), lateGame]) {
		const [ours, live] = await page.evaluate((r) => {
			const engine = document.querySelector("#engine").contentWindow.kgopt;
			return structuredClone([engine.inspect(r, 0), engine.inspect(r, 20)]);
		}, raw);
		const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.05 * Math.abs(b) + 0.01, `${what}: ${a} vs live ${b}`);
		close(ours.happiness, live.happiness, "happiness");
		for (const name in live.rates) close(ours.rates[name], live.rates[name], name + " rate");
		// "kittens" is a display counter, not a storage cap
		for (const name in live.caps) if (name !== "kittens") close(ours.caps[name], live.caps[name], name + " cap");
	}
});

test("a fresh engine gives the same answer as a used one", async () => {
	const pick = (r) => r.items.map((i) => [i.id, i.rateDelta.map((d) => d.name), i.capDelta.map((d) => d.name)]);
	const fresh = pick(await analyzeFresh(lateGame));
	assert.deepEqual(fresh, pick(await analyze(lateGame)));
});

test("analysis is repeatable: evaluating purchases leaves no trace", async () => {
	const first = await analyze(lateGame);
	const second = await analyze(lateGame);
	assert.deepEqual(second.items.map((i) => [i.id, i.count, i.prices]), first.items.map((i) => [i.id, i.count, i.prices]));
});

test("UI shows a ranked table, and rejects garbage", async () => {
	await page.fill("#save", lateGame);
	await page.click("#run");
	await page.waitForSelector("#items tr");
	await page.fill("#save", "not a save");
	await page.click("#run");
	await page.waitForFunction(() => document.querySelector("#error").textContent.startsWith("Could not read"));
});

/* A late-game save set up to burn crystals, with engineers either idle or making eludium. */
const crystalSave = (engineers) => page.evaluate(([raw, engineers]) => {
	const frame = document.querySelector("#engine").contentWindow;
	const core = frame.kgcore, game = frame.gamePage;
	core.loadSave(raw);
	for (const name of ["timeCrystal", "unobtainium"]) game.resPool.get(name).unlocked = true;
	game.resPool.get("timeCrystal").value = 1000;
	game.resPool.get("alloy").value = 1e12;
	game.diplomacy.get("leviathans").unlocked = true;
	game.diplomacy.get("leviathans").duration = 400;
	for (const [list, name, val] of [[game.space, "moonOutpost", 20], [game.time, "ressourceRetrieval", 3]]) {
		const meta = list === game.space ? game.space.getBuilding(name) : game.time.getCFU(name);
		meta.val = meta.on = val;
		meta.unlocked = true;
	}
	game.space.getPlanet("moon").unlocked = game.space.getPlanet("moon").reached = true;
	game.workshop.get("chronoforge").researched = true;
	game.workshop.get("chronoEngineers").researched = true;
	game.workshop.getCraft("eludium").unlocked = true;
	game.village.getJob("engineer").unlocked = true;
	game.village.getJob("engineer").value = engineers;
	// the game unassigns everyone if crafts claim more engineers than there are
	for (const craft of game.workshop.crafts) craft.value = craft.name === "eludium" ? engineers : 0;
	// consumption comes from the kittens, not from the number on the craft
	game.village.sim.kittens.forEach((k) => { if (k.job === "engineer") { k.job = null; k.engineerSpeciality = null; } });
	game.village.sim.kittens.slice(0, engineers).forEach((k) => { k.job = "engineer"; k.engineerSpeciality = "eludium"; k.rank = 10; });
	game.bld.get("factory").val = game.bld.get("factory").on = 10;
	return JSON.stringify(game.save());
}, [lateGame, engineers]);

test("time crystals: the predicted return matches actually burning them", async () => {
	for (const engineers of [0, 2]) {
		const raw = await crystalSave(engineers);
		const [predicted, actual, eaten] = await page.evaluate((r) => {
			const frame = document.querySelector("#engine").contentWindow;
			const core = frame.kgcore, game = frame.gamePage;
			const predicted = frame.kgopt.timeCrystals(r).now;
			core.loadSave(r);
			core.settle();
			const shatter = new frame.classes.ui.time.ShatterTCBtnController(game);
			const model = shatter.fetchModel({prices: [{name: "timeCrystal", val: 1}]});
			const unob = game.resPool.get("unobtainium"), alicorn = game.resPool.get("alicorn");
			const burns = game.calendar.yearsPerCycle * 10;
			let mined = 0;
			const alicorns = alicorn.value;
			game.calendar.day = 0;
			game.calendar.season = 0;
			for (let i = 0; i < burns; i++) {
				game.time.heat = 0;
				unob.value = unob.maxValue / 2;
				shatter.doShatterAmt(model, 1);
				mined += unob.value - unob.maxValue / 2;
			}
			const actual = mined / predicted.tradePrice * predicted.perTrade / burns +
				(alicorn.value - alicorns) / 25 * (1 + game.getEffect("tcRefineRatio")) / burns;
			return [predicted.returnAverage, actual, predicted.engineersEat];
		}, raw);
		assert.ok(actual > 0, "burning produced nothing");
		assert.equal(eaten > 0, engineers > 0, "fixture engineers: " + engineers);
		assert.ok(Math.abs(predicted - actual) <= 0.05 * actual, `engineers ${engineers}: predicted ${predicted}, burned ${actual}`);
	}
});

test("time crystals: furnace automation adds the predicted free years", async () => {
	const raw = await crystalSave(0);
	const [predicted, actual] = await page.evaluate((r) => {
		const frame = document.querySelector("#engine").contentWindow;
		const core = frame.kgcore, game = frame.gamePage;
		core.loadSave(r);
		core.settle();
		const furnace = game.time.getCFU("blastFurnace");
		furnace.val = furnace.on = 3;
		furnace.heat = 0;
		furnace.isAutomationEnabled = false;
		game.time.heat = 0;
		// at 10 heat a burn, 3 furnaces without boilers cannot hold a full round: no Redmoon loop, so automation is worth it
		game.challenges.getChallenge("1000Years").researched = false;
		game.time.getCFU("timeBoiler").val = game.time.getCFU("timeBoiler").on = 0;
		const off = JSON.stringify(game.save());
		const lever = frame.kgopt.timeCrystals(off).levers.find((l) => l.label.includes("automation"));
		core.loadSave(off);
		core.settle();
		const shatter = new frame.classes.ui.time.ShatterTCBtnController(game);
		const model = shatter.fetchModel({prices: [{name: "timeCrystal", val: 1}]});
		const year = game.calendar.year;
		game.time.getCFU("blastFurnace").isAutomationEnabled = true;
		shatter.doShatterAmt(model, 40);
		while (game.time.heat > 0 || game.time.getCFU("blastFurnace").heat >= 100) game.time.update();
		return [lever.after.freeYears, (game.calendar.year - year - 40) / 40];
	}, raw);
	assert.ok(Math.abs(predicted - actual) <= 0.03, `predicted ${predicted} free years per burn, got ${actual}`);
});

test("time crystals: the Redmoon loop earns what playing it earns", async () => {
	const raw = await crystalSave(0);
	const [view, small, cycleKept, played] = await page.evaluate((r) => {
		const frame = document.querySelector("#engine").contentWindow;
		const core = frame.kgcore, game = frame.gamePage, cal = game.calendar;
		core.loadSave(r);
		core.settle();
		game.challenges.getChallenge("1000Years").researched = false;
		game.time.getCFU("timeBoiler").val = game.time.getCFU("timeBoiler").on = 0;
		const furnace = game.time.getCFU("blastFurnace");
		furnace.val = furnace.on = 3;
		const small = frame.kgopt.timeCrystals(JSON.stringify(game.save())).now.loop;
		core.loadSave(r);
		core.settle();
		game.challenges.getChallenge("1000Years").researched = false;
		game.time.getCFU("timeBoiler").val = game.time.getCFU("timeBoiler").on = 0;
		furnace.val = furnace.on = 13;
		furnace.isAutomationEnabled = false;
		const retrieval = game.time.getCFU("ressourceRetrieval");
		retrieval.val = retrieval.on = 60;
		game.space.getBuilding("moonOutpost").val = game.space.getBuilding("moonOutpost").on = 60;
		game.prestige.getPerk("numeromancy").researched = true;
		cal.cycle = cal.cycles.findIndex((c) => c.name === "redmoon");
		cal.cycleYear = cal.season = cal.day = 0;
		cal.festivalDays = 4000;
		game.time.heat = 0;
		const save = JSON.stringify(game.save());
		const view = structuredClone(frame.kgopt.timeCrystals(save));
		const loop = view.now.loop;
		if (!loop) return [view, small];

		core.loadSave(save);
		core.settle();
		const rand = game.rand;
		game.rand = (n) => n - 1; // no random events
		const unob = game.resPool.get("unobtainium"), alicorn = game.resPool.get("alicorn");
		const refine = 1 + game.getEffect("tcRefineRatio");
		const rounds = 2, start = [cal.cycle, cal.cycleYear];
		let earned = 0;
		const collect = () => {
			earned += unob.value / view.now.tradePrice * view.now.perTrade + alicorn.value / 25 * refine;
			unob.value = alicorn.value = 0;
		};
		unob.value = alicorn.value = 0;
		for (let i = 0; i < rounds; i++) {
			for (let n = 0; n < loop.seconds * game.ticksPerSecond; n++) { game.updateModel(); cal.tick(); }
			collect();
			earned -= loop.price;
			game.time.shatter(cal.yearsPerCycle * 10);
			collect();
		}
		game.rand = rand;
		return [view, small, cal.cycle === start[0] && cal.cycleYear === start[1], earned / (rounds * loop.seconds) * 3600];
	}, raw);
	assert.equal(small, null, "a round must fit under the heat limit");
	assert.ok(view.now.loop, "no loop found");
	assert.ok(cycleKept, "a round must land on the same Redmoon year");
	assert.ok(Math.abs(view.now.loop.perHour - played) <= 0.05 * played, `predicted ${view.now.loop.perHour}, played ${played}`);
	assert.ok(view.now.returnRound > view.now.returnAverage, "the festival must count");
	assert.equal(view.levers.find((l) => l.label.includes("automation")), undefined);
	const furnace = view.levers.find((l) => l.id === "blastFurnace");
	assert.ok(furnace.after.loop.perHour > view.now.loop.perHour);
});

test("time crystals: free changes are listed and measured", async () => {
	const raw = await crystalSave(2);
	const result = await page.evaluate((r) => structuredClone(document.querySelector("#engine").contentWindow.kgopt.timeCrystals(r)), raw);
	const engineers = result.levers.find((l) => l.free && l.label.includes("engineers"));
	assert.ok(engineers.after.returnRound > result.now.returnRound);
	assert.ok(engineers.after.perHourAverage > result.now.perHourAverage);
	// retrieval changes what burning returns, not what normal play earns
	const retrieval = result.levers.find((l) => l.id === "ressourceRetrieval");
	assert.ok(Math.abs(retrieval.after.perHourAverage - result.now.perHourAverage) < 1e-9);
});

test("unlock plan: following it makes the blocked purchase affordable in storage", async () => {
	const {items} = await analyze(lateGame);
	let solved = 0;
	for (const item of items.filter((i) => i.capped.length).slice(0, 4)) {
		const [plan, fits] = await page.evaluate(([r, kind, id]) => {
			const frame = document.querySelector("#engine").contentWindow;
			const core = frame.kgcore, game = frame.gamePage;
			const plan = frame.kgopt.unlockPlan(r, kind, id);
			core.loadSave(r);
			core.settle();
			const find = (k, i) => core.candidates().find((c) => c.kind === k && c.id === i);
			const target = find(kind, id);
			for (const buy of plan.buys) for (let n = 0; n < buy.amount; n++) core.purchase(find(buy.kind, buy.id));
			const caps = core.caps();
			const fits = target.prices.every((p) => !(caps[p.name] > 0) || p.val <= caps[p.name] || p.val <= game.resPool.get(p.name).value);
			return structuredClone([plan, fits]);
		}, [lateGame, item.kind, item.id]);
		assert.equal(fits, plan.solved, item.id);
		if (plan.solved) solved++;
	}
	assert.ok(solved > 0, "nothing could be planned");
});

test("UI shows the time crystal page and plans an unlock", async () => {
	await page.fill("#save", await crystalSave(2));
	await page.click("#run");
	await page.waitForSelector("#items tr");
	await page.click("#viewTc");
	await page.waitForSelector("#levers tr");
	await page.click("#viewBuy");
	await page.check("#showBlocked");
	await page.click("#items button.small >> nth=0");
	await page.waitForSelector("#items .plan");
});

test("unicorn view: burns match the game, levers and necrocorns are measured", async () => {
	await page.reload();
	await page.waitForFunction(() => document.querySelector("#run").textContent !== "Loading engine…");
	const [view, mined, corruption] = await page.evaluate((r) => {
		const frame = document.querySelector("#engine").contentWindow;
		const core = frame.kgcore, game = frame.gamePage;
		core.loadSave(r);
		core.settle();
		for (const name of ["unicorns", "alicorn", "ivory"]) game.resPool.get(name).unlocked = true;
		game.resPool.get("alicorn").value = 100;
		game.resPool.get("timeCrystal").value = 100;
		game.bld.get("ziggurat").val = game.bld.get("ziggurat").on = 5;
		game.bld.get("ziggurat").unlocked = true;
		game.bld.get("unicornPasture").val = game.bld.get("unicornPasture").on = 10;
		game.bld.get("unicornPasture").unlocked = true;
		for (const [name, val] of [["unicornTomb", 3], ["sunspire", 2], ["marker", 1]]) {
			const z = game.religion.getZU(name);
			z.val = z.on = val;
			z.unlocked = true;
		}
		game.religionTab.visible = true;
		game.religion.getRU("transcendence").val = game.religion.getRU("transcendence").on = 1;
		game.religion.transcendenceTier = 12;
		game.religion.getTU("blackRadiance").unlocked = true;
		game.resPool.get("sorrow").value = 10;
		game.resPool.get("sorrow").unlocked = true;
		const save = JSON.stringify(game.save());
		const view = structuredClone(frame.kgopt.unicorns(save));
		core.loadSave(save);
		core.settle();
		const unicorns = game.resPool.get("unicorns"), before = unicorns.value, corruption = game.religion.corruption;
		game.time.shatter(50);
		return [view, (unicorns.value - before) / 50, game.religion.corruption - corruption];
	}, lateGame);
	assert.ok(view.perBurn.unicorns > 0);
	// random rifts can only add to the steady part
	assert.ok(mined >= view.perBurn.unicorns * 0.9, `${mined} vs ${view.perBurn.unicorns}`);
	assert.equal(corruption, 0);
	assert.ok(view.now.necrocornHeld < view.now.necrocorn);
	const pasture = view.levers.find((l) => l.id === "unicornPasture");
	assert.ok(pasture.after.unicorns > view.now.unicorns);
	assert.ok(view.levers.find((l) => l.id === "marker").after.necrocorn > view.now.necrocorn);
	assert.ok(view.levers.find((l) => l.id === "blackRadiance").after.necrocorn > view.now.necrocorn);
	assert.equal(view.levers.find((l) => l.id === "barn"), undefined);
});

test("UI shows the unicorn view", async () => {
	await page.fill("#save", await earlySave());
	await page.click("#run");
	await page.waitForSelector("#items tr");
	await page.click("#viewUni");
	await page.waitForSelector("#uniView p");
});

/* A late-game save with working relic stations, hashrates and a stock of alicorns. */
const religionSave = () => page.evaluate((r) => {
	const frame = document.querySelector("#engine").contentWindow;
	const core = frame.kgcore, game = frame.gamePage;
	core.loadSave(r);
	core.settle();
	const set = (meta, val) => { meta.val = meta.on = val; meta.unlocked = true; };
	game.calendar.day = 10; // the fixture is in a temporal paradox, which stops all income
	const kairo = game.space.getPlanet("kairo");
	kairo.unlocked = kairo.reached = true;
	set(game.space.getBuilding("spaceBeacon"), 25);
	set(game.space.getBuilding("entangler"), 4);
	game.workshop.get("relicStation").researched = true;
	for (const [name, val] of [["blackPyramid", 8], ["marker", 10], ["sunspire", 10], ["unicornUtopia", 10]]) set(game.religion.getZU(name), val);
	set(game.bld.get("ziggurat"), 20);
	for (const [name, val] of [["blackNexus", 10], ["blackCore", 14]]) set(game.religion.getTU(name), val);
	game.resPool.get("alicorn").value = 100;
	game.resPool.get("alicorn").unlocked = true;
	game.resPool.get("hashrates").value = 4870;
	game.resPool.get("gflops").value = 1000;
	core.settle();
	game.resPool.get("sorrow").value = game.resPool.get("sorrow").maxValue;
	return JSON.stringify(game.save());
}, lateGame);

test("relics: the beacon rate matches the game running its own ticks", async () => {
	const raw = await religionSave();
	const [rate, live, relicItem, hashesBefore, hashesAfter] = await page.evaluate((r) => {
		const frame = document.querySelector("#engine").contentWindow;
		const core = frame.kgcore, game = frame.gamePage;
		const items = frame.kgopt.analyze(r, {}).items;
		core.loadSave(r);
		const hashesBefore = game.resPool.get("hashrates").value;
		core.settle();
		const hashesAfter = game.resPool.get("hashrates").value;
		const rate = core.rates().relic, relic = game.resPool.get("relic");
		const days = 20, start = relic.value;
		for (let i = 0; i < days * game.calendar.ticksPerDay; i++) { game.updateModel(); game.calendar.tick(); }
		return [rate, (relic.value - start) / (days * game.calendar.ticksPerDay / game.ticksPerSecond),
			items.filter((i) => i.prices.some((p) => p.name === "relic")).map((i) => i.missing), hashesBefore, hashesAfter];
	}, raw);
	assert.ok(rate > 0, "no relic source");
	assert.ok(Math.abs(rate - live) <= 0.06 * live, `rate ${rate}, live ${live}`);
	assert.ok(relicItem.length > 0 && relicItem.every((m) => !m.includes("relic")));
	assert.equal(hashesAfter, hashesBefore, "measuring must not spend gflops");
});

test("religion view: plans and gains match buying things in the game", async () => {
	const raw = await religionSave();
	const [view, pyramids, necrocorn, after] = await page.evaluate((r) => {
		const frame = document.querySelector("#engine").contentWindow;
		const core = frame.kgcore, game = frame.gamePage;
		const view = structuredClone(frame.kgopt.religion(r));
		const after = structuredClone(core.context().rates.relic); // the save is loaded again afterwards
		const buy = (name, count) => {
			core.loadSave(r);
			const meta = game.religion.getZU(name);
			meta.val += count;
			meta.on += count;
			game.upgrade({ zigguratUpgrades: [name] });
			for (let i = 0; i < 20; i++) game.updateModel();
		};
		buy("blackPyramid", view.pyramids.count);
		const pyramids = game.getEffect("relicPerDay") * 3600 * game.ticksPerSecond / game.calendar.ticksPerDay;
		buy("marker", 1);
		return [view, pyramids, game.religion.getCorruptionPerTick(false) * game.ticksPerSecond * 3600, after];
	}, raw);
	assert.ok(view.pyramids.count > 0);
	assert.ok(Math.abs(view.pyramids.relic - pyramids) <= 0.02 * pyramids, `${view.pyramids.relic} vs ${pyramids}`);
	const all = view.groups.flatMap((g) => g.items);
	const marker = all.find((i) => i.id === "marker");
	assert.ok(Math.abs(marker.after.necrocorn - necrocorn) <= 0.01 * necrocorn, `${marker.after.necrocorn} vs ${necrocorn}`);
	const ivory = view.groups.find((g) => g.currency === "ivory").items;
	for (let i = 1; i < ivory.length; i++) assert.ok(ivory[i - 1].perCost >= ivory[i].perCost);
	assert.ok(view.hashrate.level > 0 && view.hashrate.gain > 0 && view.hashrate.seconds > 0);
	assert.ok(all.every((i) => Number.isFinite(i.day)));
	assert.ok(after >= 0);
});

test("UI shows the religion view, also for an early save", async () => {
	for (const [raw, selector] of [[await religionSave(), "#relView table"], [await earlySave(), "#relView p"]]) {
		await page.fill("#save", raw);
		await page.click("#run");
		await page.waitForFunction(() => !document.querySelector("#run").disabled);
		await page.click("#viewRel");
		await page.waitForSelector(selector);
		assert.equal(await page.locator("#relView > .bad").count(), 0);
	}
});

test("nothing is requested from outside the local server", () => {
	assert.deepEqual(external, []);
});
