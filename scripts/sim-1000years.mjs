// Starter harness for simulating a first 1000 Years run. See docs/handoff-1000years.md.
//   node scripts/sim-1000years.mjs <exported-save.txt> [game-hours]
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";

const [file, hours = "0.1"] = process.argv.slice(2);
if (!file) throw new Error("usage: node scripts/sim-1000years.mjs <exported-save.txt> [game-hours]");
const raw = readFileSync(file, "utf8").trim();

const server = await serve(0);
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	await page.goto("http://127.0.0.1:" + server.address().port);
	await page.waitForFunction(() => document.querySelector("#run").textContent === "Analyze");
	const out = await page.evaluate(([raw, hours]) => {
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

		// TODO: the strategy goes here. Called once per game second (5 ticks).
		// Buy with core.candidates() + core.purchase(c), craft, assign jobs, praise, burn.
		const policy = () => {};

		const initial = snapshot();
		const total = Math.round(hours * 3600 * game.ticksPerSecond);
		const began = performance.now();
		let tick = 0;
		for (; tick < total && performance.now() - began < 100000; tick++) {
			game.update();
			game.calendar.tick();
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
			initial, reached, simulatedHours: tick / game.ticksPerSecond / 3600,
			ticksPerSecondWallClock: Math.round(tick / ((performance.now() - began) / 1000)),
			pathToPhysics: [...path], research,
		};
	}, [raw, Number(hours)]);
	console.log(JSON.stringify(out, null, 2));
} finally {
	await browser.close();
	server.close();
}
