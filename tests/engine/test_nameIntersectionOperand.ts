// A defined name standing for a reference, spaced from a bracket after it (`x (y)`), is an operand of the intersection
// operator as its reference written there is, not a call of the name (#568).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { substituteName } from "../../src/engine/nameBinding.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";

// Sheet1 holds 1..9 in A1:C3; the formula is written in A4.
const GRID = [1, 4, 7].map((start) => [start, start + 1, start + 2].map((value) => ({ v: value })));
const NAMES: DefinedNameSpec[] = [
  { name: "x", refersTo: "=Sheet1!$A$1:$B$2" },
  { name: "y", refersTo: "=Sheet1!$B$2" },
  { name: "w", refersTo: "=x" },
  { name: "u", refersTo: "=(Sheet1!$B$2)" },
  { name: "k", refersTo: "=5" },
  { name: "f", refersTo: "=LAMBDA(a,a+1)" },
  { name: "INDEX", refersTo: "=Sheet1!$A$1" },
  { name: "g", refersTo: "=ATAN2" },
  { name: "lg", refersTo: "=Sheet1!LOG10" },
];

/** What `formula` answers in A4 of Sheet1, beside the names. */
const answer = (formula: string): CellValue => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data: [...GRID, [{ v: formula }]], names: NAMES }]);
  return sheet?.data[3]?.[0] ?? null;
};

/** `formula` with each name written as its reference. */
const writtenOut = (formula: string): string =>
  formula.replaceAll(/\b[xwy]\b/g, (name) => (name === "y" ? "Sheet1!$B$2" : "Sheet1!$A$1:$B$2")).replaceAll(/\bu\b/g, "(Sheet1!$B$2)");

describe("a defined name standing for a reference beside a bracketed operand", () => {
  it("answers the intersection, as the reference written in its place does", () => {
    ["=SUM(x y)", "=x y", "=SUM(x (y))", "=SUM(x  (y))", "=ROWS(x (A1:B1))", "=SUM(w (y))", "=SUM(u (x))", "=SUM(x (u))", "=x (1)"].forEach((formula) =>
      assert.deepEqual(answer(formula), answer(writtenOut(formula)), formula),
    );
    assert.equal(answer("=SUM(x y)"), 5);
    assert.equal(answer("=SUM(x (A1:B1))"), 3);
  });

  it("keeps a call written against its name, and a name standing for no reference, as before", () => {
    assert.deepEqual(answer("=x(1)"), answer("=(Sheet1!$A$1:$B$2)(1)"));
    assert.equal(answer("=x(1)"), "#REF!");
    assert.equal(answer("=f (2)"), 3);
    assert.equal(answer("=f(2)"), 3);
    assert.deepEqual(answer("=k (1)"), answer("=(5)(1)"));
  });

  it("keeps the call of a name spelled as a function, and reads a function's name as no cell", () => {
    assert.equal(answer("=SUM(INDEX (A1:B2,2,2))"), 5);
    assert.deepEqual(answer("=g (1,1)"), answer("=ATAN2 (1,1)"));
    assert.equal(answer("=SUM(lg (A1))"), "#NULL!");
  });
});

describe("substituteName with a binding standing for a reference", () => {
  const reference = { name: "x", text: "(A1:B2)", standsForReference: true };

  it("writes the name in as an operand where spaces part it from a bracket", () => {
    assert.equal(substituteName("x (B2)", reference), "(A1:B2) (B2)");
    assert.equal(substituteName("SUM(X  (B2))", reference), "SUM((A1:B2)  (B2))");
  });

  it("calls it where the bracket touches the name, or where the binding stands for no reference", () => {
    assert.equal(substituteName("x(B2)", reference), "((A1:B2))(B2)");
    assert.equal(substituteName("x (B2)", { name: "x", text: "(A1:B2)" }), "((A1:B2))(B2)");
    assert.equal(substituteName("x B2", reference), "(A1:B2) B2");
  });
});
