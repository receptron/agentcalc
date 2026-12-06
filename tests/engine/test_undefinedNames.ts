// A name that nothing resolves (no function, cell reference or bound LET / LAMBDA name) is #NAME?, as Excel
// answers an undefined name. It used to come back as the formula's own text ("foo+1", "1=x").
// The generated check: putting an undefined name into any operand position makes the formula #NAME?, and the
// same formula with a value there does not. Rerun with UNDEFINED_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [[3], [4]];

describe("an undefined name", () => {
  it("is #NAME? alone, in arithmetic, in a comparison and in a join", () => {
    ["=FOO", "=foo+1", '="a"=foo', '=foo&"!"', "=-foo", "=(foo)", "=foo%", "=A1+foo", "=foo=A1:A2"].forEach((formula) =>
      assert.equal(valueBelow(ROWS, formula), "#NAME?", formula),
    );
  });

  it("is #NAME? when written in letters other than English, as Excel names may be", () => {
    ["=名前", "=名前+1", "=Größe", '=CONCAT(名前,"x")'].forEach((formula) => assert.equal(valueBelow(ROWS, formula), "#NAME?", formula));
    assert.equal(valueBelow(ROWS, '="名前"&"x"'), "名前x");
  });

  it("is #NAME? as an argument, where it used to be #VALUE! or its text", () => {
    ["=SUM(foo,1)", '=CONCAT(foo,"x")', "=IF(TRUE,foo,0)", "=LET(x,1,foo)", "=LAMBDA(v,v+1)(foo)"].forEach((formula) =>
      assert.equal(valueBelow(ROWS, formula), "#NAME?", formula),
    );
  });

  it("is a #NAME? criteria, which counts the #NAME? cells as any error criteria counts its own", () => {
    assert.equal(valueBelow(ROWS, "=COUNTIF(A1:A2,foo)"), 0);
    assert.equal(valueBelow([[3], ["=foo"]], "=COUNTIF(A1:A2,foo)"), 1);
  });

  it("leaves bound names, logical values, numbers in exponent form and text as they were", () => {
    assert.equal(valueBelow(ROWS, "=LET(x,A1,x*2)"), 6);
    assert.equal(valueBelow(ROWS, "=LAMBDA(v,v+A2)(1)"), 5);
    assert.equal(valueBelow(ROWS, "=TRUE"), true);
    assert.equal(valueBelow(ROWS, "=true&1"), "TRUE1");
    assert.equal(valueBelow(ROWS, "=1e3+A1"), 1003);
    assert.equal(valueBelow(ROWS, '="foo"&"bar"'), "foobar");
    assert.equal(valueBelow(ROWS, '=IF(FALSE,foo,"skipped")'), "skipped");
  });
});

const baseSeed = Number(process.env.UNDEFINED_NAME_SEED ?? Date.now() % 1_000_000);
const NAMES = ["foo", "BAR", "x_y", "abc", "Qty", "名前", "Größe"];
const VALUES = ["1", "A1", '"t"', "TRUE", "A2"];
const SHAPES = ["#", "#+1", "A1*#", '#&"!"', "#=A2", "SUM(#,2)", "CONCAT(#,A1)", "IF(A1>0,#,0)", "-(#)", "LET(v,#,v)"];

describe(`an undefined name makes the formula #NAME?, a value in its place does not (seed ${baseSeed})`, () => {
  it("over generated formulas", () => {
    const random = seededRandom(baseSeed);
    const pick = (list: string[]): string => list[Math.floor(random() * list.length)] ?? "";
    Array.from({ length: 200 }).forEach(() => {
      const shape = pick(SHAPES);
      const undefinedName = `=${shape.replace("#", pick(NAMES))}`;
      const value = `=${shape.replace("#", pick(VALUES))}`;
      assert.equal(valueBelow(ROWS, undefinedName), "#NAME?", `seed ${baseSeed}: ${undefinedName}`);
      assert.notEqual(valueBelow(ROWS, value), "#NAME?", `seed ${baseSeed}: ${value}`);
    });
  });
});
