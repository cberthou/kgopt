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
	browser = await chromium.launch();
	page = await browser.newPage();
	page.on("request", (r) => { if (!r.url().startsWith(url)) external.push(r.url()); });
	await page.goto(url);
	await page.waitForFunction(() => document.querySelector("#run").textContent === "Analyze");
});

after(async () => {
	await browser.close();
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

test("nothing is requested from outside the local server", () => {
	assert.deepEqual(external, []);
});
