// Zero-dependency static server: app/ at /, the fetched game at /game/.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = (p) => fileURLToPath(new URL(p, import.meta.url));
const APP = root("../app");
const GAME = root("../vendor/kittensgame");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".jsx": "text/javascript", ".css": "text/css", ".json": "application/json" };

export function serve(port) {
	const server = createServer(async (req, res) => {
		try {
			let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
			if (path === "/") path = "/index.html";
			const [base, rest] = path.startsWith("/game/") ? [GAME, path.slice(6)] : [APP, path.slice(1)];
			const file = normalize(join(base, rest));
			if (!file.startsWith(base + sep)) throw new Error("outside root");
			const body = await readFile(file);
			res.writeHead(200, { "content-type": (TYPES[extname(file)] || "application/octet-stream") + "; charset=utf-8" });
			res.end(body);
		} catch {
			res.writeHead(404).end("Not found");
		}
	});
	return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	if (!existsSync(GAME)) {
		console.error("Game engine missing. Run: npm run setup");
		process.exit(1);
	}
	const server = await serve(Number(process.env.PORT) || 8080);
	console.log("Optimizer at http://127.0.0.1:" + server.address().port);
}
