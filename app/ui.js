"use strict";

const $ = (id) => document.getElementById(id);
const store = {
	get save() { return localStorage.getItem("kgopt.save") || ""; },
	set save(v) { try { localStorage.setItem("kgopt.save", v); } catch { /* quota: not worth failing over */ } },
	get weights() { try { return JSON.parse(localStorage.getItem("kgopt.weights")) || {}; } catch { return {}; } },
	set weights(v) { localStorage.setItem("kgopt.weights", JSON.stringify(v)); }
};

let result = null;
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

async function run() {
	const raw = $("save").value.replace(/\s/g, "");
	if (!raw) return;
	$("error").textContent = "";
	$("run").disabled = true;
	$("run").textContent = "Analyzing…";
	await new Promise((r) => setTimeout(r, 30)); // let the button repaint
	try {
		const engine = $("engine").contentWindow.kgopt;
		// structured copy out of the frame, so nothing keeps referencing engine objects
		result = structuredClone(engine.analyze(raw, { weights: store.weights }));
		store.save = raw;
		const s = result.summary;
		$("summary").textContent = `Year ${s.year} · ${s.kittens}/${s.maxKittens} kittens · ${result.items.length} purchases evaluated`;
		$("results").hidden = false;
		renderWeights();
		renderTabs();
		renderItems();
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
