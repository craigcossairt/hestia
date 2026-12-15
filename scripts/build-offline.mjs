// Standalone public shell. Bundle only local cooking components, never SSR
// payloads, account settings, the recipe library or an authentication client.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const cssFile = resolve("app/globals.css");
const shared = (await readFile(cssFile, "utf8")).replace(
  '@import "tailwindcss";',
  '@import "tailwindcss" source(none);\n@source "../components/recipe";\n@source "../offline";',
);
const kitchen = await readFile("app/(app)/recipes/[id]/kitchen.css", "utf8");
const [{ css }, bundle] = await Promise.all([
  postcss([tailwind({ optimize: true })]).process(shared + "\n" + kitchen, { from: cssFile }),
  build({
    entryPoints: ["offline/reader.tsx"],
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    bundle: true,
    minify: true,
    write: false,
    legalComments: "inline",
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"' },
  }),
]);
if (
  Object.keys(bundle.metafile.inputs).some((name) =>
    /^(app\/|lib\/supabase\/|node_modules\/(@supabase|next)\/)/.test(name),
  )
) {
  throw new Error("Keep application and server imports out of the offline shell.");
}
const code = bundle.outputFiles[0].contents;
const digest = createHash("sha256").update(code).update(css);
for (const name of [
  "offline-cook.html",
  "offline-shopping.html",
  "offline-shopping.js",
  "offline-shopping-store.js",
  "offline-appearance.js",
]) {
  digest.update(await readFile("public/" + name));
}
await Promise.all([
  writeFile("public/offline-reader.js", code),
  writeFile("public/offline-kit.css", css),
  writeFile(
    "public/offline-version.js",
    'self.hestiaOfflineVersion="' + digest.digest("hex").slice(0, 16) + '";\n',
  ),
]);
console.log("Offline reader built (" + code.length + " bytes plus " + css.length + " bytes CSS).");
