// What docs/functions.md says a formula can call must be exactly what the engine registers: a documented name
// the engine lacks evaluates to #NAME?, and a registered one the page omits is invisible.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registeredFunctionsByCategory } from "../../src/engine/functionList.ts";
import { FUNCTION_NAME_SOURCE } from "../../src/engine/functionName.ts";
import "../../src/engine/functions/index.ts";

const FUNCTIONS_DOC_PATH = path.join(import.meta.dirname, "../../docs/functions.md");

/** `### Category` → the backticked names under it, within the page's "Supported Functions" section. */
const documentedFunctionsByCategory = (page: string): Map<string, string[]> => {
  const start = page.indexOf("## Supported Functions\n");
  assert.notEqual(start, -1, "docs/functions.md has a Supported Functions section");
  const end = page.indexOf("\n## ", start + 1);
  const section = page.slice(start, end === -1 ? undefined : end);
  const entries = section
    .split("\n### ")
    .slice(1)
    .map((block): [string, string[]] => {
      const [heading = "", ...lines] = block.split("\n");
      return [heading.trim(), [...lines.join("\n").matchAll(new RegExp(`\`(${FUNCTION_NAME_SOURCE})\``, "gi"))].map((match) => match[1] ?? "").toSorted()];
    });
  const headings = entries.map(([heading]) => heading);
  assert.deepEqual(headings, [...new Set(headings)], "each category appears once");
  return new Map(entries);
};

describe("documented functions match the registry", () => {
  it("docs/functions.md lists every registered function under its category, and nothing else", () => {
    // A Windows checkout gives the page CRLF line endings.
    const documented = documentedFunctionsByCategory(fs.readFileSync(FUNCTIONS_DOC_PATH, "utf8").replaceAll("\r\n", "\n"));
    assert.deepEqual(Object.fromEntries(documented), registeredFunctionsByCategory());
  });
});
