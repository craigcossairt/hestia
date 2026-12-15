import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
function discover(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? discover(path) : entry.name.endsWith(".test.ts") ? [path] : [];
  });
}
const result = spawnSync(process.execPath, ["--experimental-strip-types", "--import", "./scripts/register-source.mjs", "--test", ...discover("lib")], { stdio: "inherit" });
process.exit(result.status ?? 1);
