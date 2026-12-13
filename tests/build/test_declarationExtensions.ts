// The declaration post-pass: relative specifiers gain `.js` or `/index.js` by what exists, and nothing else moves.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { explicitSpecifier, withExplicitExtensions } from "../../scripts/declarationExtensions.ts";

const FILES = new Set(["/d/parser", "/d/functions/index", "/d/types"]);
const resolveFrom = (spec: string): string => `/d/${spec.replace(/^\.\//, "")}`;
const exists = (base: string): boolean => FILES.has(base);

describe("explicitSpecifier", () => {
  it("adds .js to a file and /index.js to a folder", () => {
    assert.equal(explicitSpecifier("./parser", resolveFrom, exists), "./parser.js");
    assert.equal(explicitSpecifier("./functions", resolveFrom, exists), "./functions/index.js");
  });
  it("leaves a specifier that already names a file, or names nothing found", () => {
    assert.equal(explicitSpecifier("./types.js", resolveFrom, exists), "./types.js");
    assert.equal(explicitSpecifier("./data.json", resolveFrom, exists), "./data.json");
    assert.equal(explicitSpecifier("./missing", resolveFrom, exists), "./missing");
    assert.equal(explicitSpecifier("", resolveFrom, exists), "");
  });
});

describe("withExplicitExtensions", () => {
  it("rewrites from, side-effect and type-import specifiers, in either quote", () => {
    const text = ['import { a } from "./parser";', "export * from './types';", 'import "./functions";', 'export type T = import("./types").CellValue;'].join(
      "\n",
    );
    assert.equal(
      withExplicitExtensions(text, resolveFrom, exists),
      [
        'import { a } from "./parser.js";',
        "export * from './types.js';",
        'import "./functions/index.js";',
        'export type T = import("./types.js").CellValue;',
      ].join("\n"),
    );
  });
  it("leaves package specifiers, comments, string types and text without imports alone", () => {
    const text = [
      'import { x } from "quickjs-emscripten-core";',
      '/** see import "./parser" and from "./types" */',
      'export declare const y: "./parser";',
      "export type T = 'import \"./parser\"';",
      "// export * from './types';",
    ].join("\n");
    assert.equal(withExplicitExtensions(text, resolveFrom, exists), text);
    assert.equal(withExplicitExtensions("", resolveFrom, exists), "");
  });
});
