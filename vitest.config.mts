import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.spec.ts"],
  },
  resolve: {
    alias: {
      "@": import.meta.dirname,
    },
  },
});
