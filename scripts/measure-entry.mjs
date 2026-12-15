// Compare like-for-like entry budgets after a Next production build. Do not
// execute manifests. The generated wrapper and JSON below are Next 16.4-specific.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const build = (path) => readFileSync(join(".next", path), "utf8");
const { rootMainFiles } = JSON.parse(build("build-manifest.json"));
const entries = [
  "today",
  "plan",
  "recipes",
  "recipes/[id]",
  "recipes/[id]/cook",
  "recipes/[id]/edit",
  "shop",
  "inventory",
  "me",
  "family",
  "stats",
  "programs",
  "coach",
];
const sizes = new Map();
const measured = entries.map((route) => {
  const id = "/(app)/" + route + "/page";
  const source = build("server/app" + id + "_client-reference-manifest.js");
  const prefix = "globalThis.__RSC_MANIFEST[" + JSON.stringify(id) + "] = ";
  const start = source.indexOf(prefix);
  if (start < 0) throw new Error("Unknown Next.js client reference format for " + id);
  const { entryJSFiles } = JSON.parse(
    source
      .slice(start + prefix.length)
      .trim()
      .replace(/;$/, ""),
  );
  const files = new Set([...rootMainFiles, ...Object.values(entryJSFiles).flat()]);
  for (const file of files) {
    if (!/^static\/chunks\/[\w.-]+\.js$/.test(file)) throw new Error("Unexpected entry file " + file);
    if (!sizes.has(file))
      sizes.set(file, gzipSync(readFileSync(join(".next", file)), { level: 9 }).byteLength);
  }
  return { route: "/" + route, files };
});
const shared = [...sizes.keys()].filter((file) => measured.every(({ files }) => files.has(file)));
const sum = (files) => [...files].reduce((total, file) => total + sizes.get(file), 0);
const kib = (files) => Number((sum(files) / 1024).toFixed(1));
const rows = measured.map(({ route, files }) => ({ route, gzipKiB: kib(files), files: files.size }));
if (process.argv.includes("--json")) console.log(JSON.stringify({ sharedKiB: kib(shared), rows }));
else {
  console.table(rows);
  console.log(
    "Includes " + kib(shared) + " KiB shared by these routes. Excludes lazy chunks, CSS, media and data.",
  );
}
