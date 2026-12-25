// Fetches the Kittens Game engine into vendor/ (gitignored: its license does not allow redistributing it here).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO = "https://github.com/nuclear-unicorn/kittensgame";
// pinned upstream commit; override with KG_REF=master to follow the live game
const REF = process.env.KG_REF || "6dee9c8ffe21eff60fc835ce18f48622c68920e7";
const dir = fileURLToPath(new URL("../vendor/kittensgame", import.meta.url));
const git = (...args) => execFileSync("git", args, { stdio: "inherit", env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" } });

if (!existsSync(dir + "/.git")) {
	git("init", "-q", dir);
	git("-C", dir, "remote", "add", "origin", REPO);
}
git("-C", dir, "fetch", "-q", "--depth", "1", "origin", REF);
git("-C", dir, "checkout", "-q", "--detach", "FETCH_HEAD");
console.log("Kittens Game engine ready at " + REF);
