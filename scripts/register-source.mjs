// Match the project's TypeScript aliases and extensionless imports in Node's test runner.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/") || specifier.startsWith(".")) {
      const base = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), root)
        : new URL(specifier, context.parentURL);
      for (const suffix of [".ts", "/index.ts"]) {
        const url = new URL(base.href + suffix);
        if (existsSync(url)) return next(url.href, context);
      }
    }
    return next(specifier, context);
  },
});
