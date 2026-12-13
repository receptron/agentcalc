import { defineConfig } from "vite";
import { globSync } from "node:fs";
import { resolve } from "node:path";

const SOURCE_ROOT = resolve(import.meta.dirname, "src/engine");

// Every module is its own file in dist, so `agentcalc/internal/<module>` and the two public entries
// share one module instance (one function registry) per module format.
const entries = Object.fromEntries(
  globSync("**/*.ts", { cwd: SOURCE_ROOT })
    .filter((file) => !file.endsWith(".d.ts"))
    .map((file) => [file.replace(/\.ts$/, "").split("\\").join("/"), resolve(SOURCE_ROOT, file)]),
);

export default defineConfig({
  build: {
    lib: {
      entry: entries,
      formats: ["es", "cjs"],
      fileName: (format, entryName) => `${entryName}.${format === "es" ? "js" : "cjs"}`,
    },
    rollupOptions: {
      // QuickJS stays a dependency the host resolves: bundled, Vite swaps Node's `module` for a browser
      // stub and the WebAssembly loader stops working under Node.
      external: ["quickjs-emscripten-core", /^@jitl\/quickjs-/],
      output: {
        exports: "named",
        preserveModules: true,
        preserveModulesRoot: "src/engine",
      },
    },
    minify: false,
  },
});
