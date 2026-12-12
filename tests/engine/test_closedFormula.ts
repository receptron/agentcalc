// A formula must close each bracket and quote it opens (`=SUM(1,2`, `="abc`, `="a""` are formulas Excel cannot read).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bracketsClosed, formulaClosed } from "../../src/engine/closedFormula.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";

const closed = (body: string): boolean => formulaClosed(formulaTokens(body));

describe("formulaClosed", () => {
  it("accepts brackets and quotes closed in order, a doubled quote inside text, and the empty formula", () => {
    ["SUM(1,2)", "((1))", "{1,2;3,4}", "SUM({1,2})", '"abc"', '""', '"a""b"', '"("', '")"', "'My Sheet'!A1", "'It''s'!A1", "", "1+2"].forEach((body) =>
      assert.equal(closed(body), true, body),
    );
  });
  it("refuses a bracket or quote left open", () => {
    ["SUM(1,2", "(1+2", "{1,2", '"abc', '"a""', '"', "'My Sheet!A1", "((1)"].forEach((body) => assert.equal(closed(body), false, body));
  });
  it("refuses a bracket closed by the other kind, or closed before it opens", () => {
    ["(1}", "{1)", "1+2)", ")(", "SUM(1,{2)}"].forEach((body) => assert.equal(closed(body), false, body));
  });
});

describe("bracketsClosed", () => {
  it("reads only the brackets, not a quote", () => {
    assert.equal(bracketsClosed(formulaTokens('"abc')), true);
    assert.equal(bracketsClosed([]), true);
  });
});
