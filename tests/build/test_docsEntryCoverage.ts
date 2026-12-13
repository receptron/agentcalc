// Every package export is either in the API reference or classified as outside it, so a new entry cannot skip `yarn docs`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { entryCoverageProblems, reachedNotExportedNames, type EntryCoverage } from "../../scripts/docsEntryCoverage.ts";
import { currentEngineApiReport } from "../api/engineApiReport.ts";

const PACKAGE_COVERAGE: Record<string, EntryCoverage> = {
  ".": { documentedBy: "src/engine/publicApi.ts" },
  "./custom-functions": { documentedBy: "src/engine/publicCustomFunctions.ts" },
  "./internal/*": { outsideReference: "internal modules, with no compatibility promise" },
  "./package.json": { outsideReference: "package metadata" },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

const readJson = (relativePath: string): Record<string, unknown> => {
  const path = fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) throw new Error(`${path} does not hold a JSON object`);
  return parsed;
};

const COVERED: Record<string, EntryCoverage> = { ".": { documentedBy: "src/a.ts" }, "./b": { outsideReference: "internal" } };

describe("entryCoverageProblems", () => {
  it("answers nothing when every export is classified and every entry point serves one", () => {
    assert.deepEqual(entryCoverageProblems([".", "./b"], ["src/a.ts"], COVERED), []);
    assert.deepEqual(entryCoverageProblems([], [], {}), []);
  });
  it("names an export no one classified", () => {
    assert.deepEqual(entryCoverageProblems([".", "./b", "./c"], ["src/a.ts"], COVERED), [
      "./c is a package export no one classified: give it a TypeDoc entry point, or say why it is outside the reference",
    ]);
  });
  it("names a classification whose export is gone", () => {
    assert.deepEqual(entryCoverageProblems(["."], ["src/a.ts"], COVERED), ["./b is classified but is not a package export"]);
  });
  it("names a documented export whose source is not an entry point, and an entry point no export uses", () => {
    assert.deepEqual(entryCoverageProblems([".", "./b"], ["src/z.ts"], COVERED), [
      ". is documented by src/a.ts, which is not a TypeDoc entry point",
      "src/z.ts is a TypeDoc entry point of no package export",
    ]);
  });
  it("answers every problem at once, an export with nothing classified included", () => {
    assert.equal(entryCoverageProblems(["./x"], ["src/y.ts"], {}).length, 2);
  });
});

describe("this package", () => {
  it("documents or classifies every export in package.json", () => {
    const exportMap = readJson("package.json")["exports"];
    const entryPoints = readJson("typedoc.json")["entryPoints"];
    assert.ok(isRecord(exportMap), "package.json has an exports map");
    assert.ok(isStringArray(entryPoints), "typedoc.json lists its entry points");
    assert.deepEqual(entryCoverageProblems(Object.keys(exportMap), entryPoints, PACKAGE_COVERAGE), []);
  });
});

const REPORT = [
  "## pkg",
  "",
  "Reached by these signatures and not exported by name:",
  "",
  "```ts",
  'const KEYS: readonly ["a"];',
  "interface Size {",
  "    width: number;",
  "}",
  "```",
  "",
  "## pkg/other",
  "",
  "Reached by these signatures and not exported by name: none.",
].join("\n");

describe("reachedNotExportedNames", () => {
  it("answers the declarations each entry's reached-and-not-exported block names, not their members", () => {
    assert.deepEqual(reachedNotExportedNames(REPORT), ["KEYS", "Size"]);
  });
  it("answers nothing for a report with no such block, an empty one, or an unclosed one", () => {
    assert.deepEqual(reachedNotExportedNames(""), []);
    assert.deepEqual(reachedNotExportedNames("Reached by these signatures and not exported by name: none."), []);
    assert.deepEqual(reachedNotExportedNames("Reached by these signatures and not exported by name:\n\n```ts\nconst A: 1;"), []);
  });
});

describe("this package's reached types", () => {
  it("are all exported, except the ones typedoc.json names as intentionally not exported", () => {
    const allowed = readJson("typedoc.json")["intentionallyNotExported"];
    assert.ok(isStringArray(allowed), "typedoc.json lists intentionallyNotExported");
    assert.deepEqual(reachedNotExportedNames(currentEngineApiReport()), [...allowed].sort());
  });
});
