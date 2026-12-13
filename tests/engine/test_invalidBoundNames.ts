// A LET name or a LAMBDA parameter that is not allowed (#531) answers #NAME? wherever it is bound. A lone
// R or C and a cell-like word past the grid are names (#807). Rerun the generated part with INVALID_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCellReferenceName, isValidName } from "../../src/engine/boundNames.ts";
import { hasInvalidParameter, writtenLambda } from "../../src/engine/nameBinding.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const NAME = "#NAME?";

describe("which names may be bound", () => {
  it("rejects R1C1 references and A1 references on Excel's grid as cell references", () => {
    ["RC", "rc", "R1", "C12", "R1C1", "r2c", "RC3", "R10C20", "A1", "xfd1048576", "TAX2023"].forEach((name) => {
      assert.equal(isValidName(name), false, name);
      assert.equal(isCellReferenceName(name), true, name);
    });
  });

  it("keeps a lone R or C, a cell-like word past the grid, and names that only start like a reference", () => {
    ["r", "R", "c", "C", "XFE1", "xyz1", "A1048577", "RCX", "R1C1X", "CR", "row", "col", "r_1", "c.x"].forEach((name) => {
      assert.equal(isValidName(name), true, name);
      assert.equal(isCellReferenceName(name), false, name);
    });
  });

  it("refuses malformed and empty names", () => {
    ["", " ", "1x", "9", "a b", "x-y", "TRUE", "false", "LET.VALUE", "$A$1", "A$1"].forEach((name) => assert.equal(isValidName(name), false, name));
    ["", "1x", "x", "$A$1"].forEach((name) => assert.equal(isCellReferenceName(name), false, name));
  });

  it("reads a LAMBDA's parameters whatever they are named", () => {
    assert.deepEqual(writtenLambda("LAMBDA(r, c, r+c)"), { params: ["r", "c"], body: "r+c" });
    assert.equal(hasInvalidParameter("LAMBDA(rc, rc)"), true);
    assert.equal(hasInvalidParameter("LAMBDA(r, r)"), false);
    assert.equal(hasInvalidParameter("LAMBDA(x, x)"), false);
    assert.equal(hasInvalidParameter("SUM(r)"), false);
  });
});

describe("Excel's recorded answers for names that look like references (fixtures/reference-like-names-excel.json)", () => {
  recordedCases("reference-like-names-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("a name that is not allowed is #NAME?", () => {
  it("in LET, a LAMBDA called or bound, and a LAMBDA given to a function", () => {
    expectAll([
      ["=LET(rc,3,rc)", NAME],
      ["=LET(R1C1,3,R1C1)", NAME],
      ["=LET(B5,3,B5)", NAME],
      ["=LAMBDA(rc,rc)(3)", NAME],
      ["=LAMBDA(A1,A1)(3)", NAME],
      ["=LAMBDA(1,1)", NAME],
      ["=LAMBDA(TRUE,1)", NAME],
      ["=LET(f,LAMBDA(r1,r1+1),f(2))", NAME],
      ["=LET(f,LAMBDA(c2,c2*2),MAP({1,2},f))", NAME],
      ["=BYROW({1,2;3,4},LAMBDA(rc,SUM(rc)))", NAME],
      ["=BYCOL({1,2;3,4},LAMBDA(c1,SUM(c1)))", NAME],
      ["=MAP({1,2},LAMBDA(R2C2,R2C2+1))", NAME],
      ["=REDUCE(0,{1,2},LAMBDA(a,rc,a+rc))", NAME],
      ["=SCAN(0,{1,2},LAMBDA(a,rc,a+rc))", NAME],
      ["=MAKEARRAY(2,2,LAMBDA(r1,c1,r1+c1))", NAME],
      ["=GROUPBY({1;2},{3;4},LAMBDA(rc,SUM(rc)))", NAME],
      ["=PIVOTBY({1;2},{1;1},{3;4},LAMBDA(rc,SUM(rc)))", NAME],
      ["=ROLLING({1;2;3},2,LAMBDA(rc,SUM(rc)))", NAME],
    ]);
  });

  it("comes before the argument count, and IFERROR still catches it", () => {
    expectAll([
      ["=BYROW({1,2;3,4},LAMBDA(rc,x,SUM(rc)))", NAME],
      ['=IFERROR(LAMBDA(rc,rc)(3),"e")', "e"],
    ]);
  });

  it("leaves valid names as they were", () => {
    expectAll([
      ["=LAMBDA(x,x)(3)", 3],
      ["=LAMBDA(x,x)", "#CALC!"],
      ["=LET(rcx,1,rcx)", 1],
      ["=LET(r,3,r+1)", 4],
      ["=LET(C,3,C*2)", 6],
      ["=LET(XYZ1,3,XYZ1+1)", 4],
      ["=LAMBDA(r,c,r&c)(1,2)", "12"],
      ["=REDUCE(0,{1,2},LAMBDA(a,r,a+r))", 3],
      ["=BYROW({1,2},LAMBDA(x,y,SUM(x)))", "#VALUE!"],
    ]);
  });
});

describe("a name that is not allowed is #NAME?", () => {
  it("a LAMBDA not called is #CALC! even with a parameter written as a cell reference, as Excel records", () => {
    expectAll([
      ["=LAMBDA(B1,x)", "#CALC!"],
      ["=LAMBDA(rc,rc)", "#CALC!"],
      ["=LAMBDA(r,c,r)", "#CALC!"],
      ["=LAMBDA(x,LAMBDA(rc,1))(1)", "#CALC!"],
    ]);
  });

  it("called, it is #NAME? where the call is written, which IFERROR catches", () => {
    expectAll([
      ["=LAMBDA(B1,x)(1)", NAME],
      ["=(LAMBDA(rc,rc))(1)", NAME],
      ["=LAMBDA(rc,rc)(1)(2)", NAME],
      ["=LAMBDA(x,LAMBDA(rc,1)(2))(1)", NAME],
      ['=IFERROR(LAMBDA(A1,1)(2),"e")', "e"],
      ["=1/0+LAMBDA(A1,1)(2)", "#DIV/0!"],
    ]);
  });
});

// Each binder with the name written at N; `zzname` is a name every binder accepts.
const BINDERS = [
  "=LET(N,3,N+1)",
  "=LAMBDA(N,N+1)(3)",
  "=LET(f,LAMBDA(N,N+1),f(3))",
  "=LET(f,LAMBDA(N,N*2),MAP({1,2},f))",
  "=BYROW({1,2;3,4},LAMBDA(N,SUM(N)))",
  "=BYCOL({1,2;3,4},LAMBDA(N,MAX(N)))",
  "=MAP({1,2},LAMBDA(N,N*2))",
  "=REDUCE(0,{1,2},LAMBDA(acc,N,acc+N))",
  "=SCAN(0,{1,2},LAMBDA(acc,N,acc+N))",
  "=MAKEARRAY(2,2,LAMBDA(N,k,N+k))",
  "=GROUPBY({1;2},{3;4},LAMBDA(N,SUM(N)))",
];
const RENAMED = "zzname";

// Cell references in A1 and R1C1 notation, logical values, and text that is no name at all.
const NOT_ALLOWED = ["RC", "rc", "R7", "c3", "R1C1", "r12c4", "RC5", "R2C", "A1", "xfd12", "TRUE", "false", "1x", "9"];
// Names that look like a reference and are none: a lone R or C, and a cell-like word past Excel's grid.
const REFERENCE_LIKE = ["r", "R", "c", "C", "XFE1", "xyz1", "A1048577", "zzz9"];
const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MIN_LETTERS = 4;
const EXTRA_LETTERS = 3;
const DIGITS_BELOW = 100;
const HALF = 0.5;

/** A name of four or more letters, then maybe digits, or a reference-like one: never a cell reference in either
 *  notation, nor a function's name. */
function allowedName(random: Random): string {
  if (random() < HALF) return pick(random, REFERENCE_LIKE);
  const letters = Array.from({ length: MIN_LETTERS + Math.floor(random() * EXTRA_LETTERS) }, () => pick(random, Array.from(LETTERS)));
  const name = `${letters.join("")}${random() < HALF ? String(Math.floor(random() * DIGITS_BELOW)) : ""}`;
  return functionRegistry.hasFunction(name) ? allowedName(random) : name;
}

const written = (binder: string, name: string): string => binder.replace(/\bN\b/g, name);
const baseSeed = Number(process.env["INVALID_NAME_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;

describe(`names × binders (seed ${baseSeed})`, () => {
  it("a name not allowed is #NAME?; an allowed one answers as the binder with any allowed name", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const binder = pick(random, BINDERS);
      if (random() < HALF) {
        const name = pick(random, NOT_ALLOWED);
        assert.equal(formulaValue(written(binder, name)), NAME, `seed ${baseSeed}: ${written(binder, name)}`);
        return;
      }
      const name = allowedName(random);
      assert.deepEqual(formulaValue(written(binder, name)), formulaValue(written(binder, RENAMED)), `seed ${baseSeed}: ${written(binder, name)}`);
    });
  });
});

describe(`a LAMBDA not called (seed ${baseSeed})`, () => {
  it("is #CALC! for a name or a cell reference as its parameter, #NAME? for anything else", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const name = random() < HALF ? pick(random, NOT_ALLOWED) : allowedName(random);
      const expected = isValidName(name) || isCellReferenceName(name) ? "#CALC!" : NAME;
      assert.equal(formulaValue(`=LAMBDA(${name},x)`), expected, `seed ${baseSeed}: ${name}`);
    });
  });
});
