// A LET name or a LAMBDA parameter that is not allowed (#531) answers #NAME? wherever it is bound,
// where it answered #CALC! or #VALUE! outside LET. Rerun the generated part with INVALID_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isValidName } from "../../src/engine/boundNames.ts";
import { hasInvalidParameter, writtenLambda } from "../../src/engine/nameBinding.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const NAME = "#NAME?";

describe("which names may be bound", () => {
  it("rejects R1C1 references as cell references", () => {
    ["R", "c", "RC", "rc", "R1", "C12", "R1C1", "r2c", "RC3", "R10C20"].forEach((name) => assert.equal(isValidName(name), false, name));
  });

  it("keeps names that only start like one", () => {
    ["RCX", "R1C1X", "CR", "row", "col", "r_1", "c.x"].forEach((name) => assert.equal(isValidName(name), true, name));
  });

  it("reads a LAMBDA's parameters whatever they are named", () => {
    assert.deepEqual(writtenLambda("LAMBDA(r, c, r+c)"), { params: ["r", "c"], body: "r+c" });
    assert.equal(hasInvalidParameter("LAMBDA(r, r)"), true);
    assert.equal(hasInvalidParameter("LAMBDA(x, x)"), false);
    assert.equal(hasInvalidParameter("SUM(r)"), false);
  });
});

describe("a name that is not allowed is #NAME?", () => {
  it("in LET, a LAMBDA called or bound, and a LAMBDA given to a function", () => {
    expectAll([
      ["=LET(r,3,r)", NAME],
      ["=LET(R1C1,3,R1C1)", NAME],
      ["=LAMBDA(r,r)(3)", NAME],
      ["=LAMBDA(r,r)", NAME],
      ["=LET(f,LAMBDA(r,r+1),f(2))", NAME],
      ["=LET(f,LAMBDA(c,c*2),MAP({1,2},f))", NAME],
      ["=BYROW({1,2;3,4},LAMBDA(r,SUM(r)))", NAME],
      ["=BYCOL({1,2;3,4},LAMBDA(c,SUM(c)))", NAME],
      ["=MAP({1,2},LAMBDA(r,r+1))", NAME],
      ["=REDUCE(0,{1,2},LAMBDA(a,r,a+r))", NAME],
      ["=SCAN(0,{1,2},LAMBDA(a,r,a+r))", NAME],
      ["=MAKEARRAY(2,2,LAMBDA(r,c,r+c))", NAME],
      ["=GROUPBY({1;2},{3;4},LAMBDA(r,SUM(r)))", NAME],
      ["=PIVOTBY({1;2},{1;1},{3;4},LAMBDA(r,SUM(r)))", NAME],
      ["=ROLLING({1;2;3},2,LAMBDA(r,SUM(r)))", NAME],
    ]);
  });

  it("comes before the argument count, and IFERROR still catches it", () => {
    expectAll([
      ["=BYROW({1,2;3,4},LAMBDA(r,x,SUM(r)))", NAME],
      ['=IFERROR(LAMBDA(r,r)(3),"e")', "e"],
    ]);
  });

  it("leaves valid names as they were", () => {
    expectAll([
      ["=LAMBDA(x,x)(3)", 3],
      ["=LAMBDA(x,x)", "#CALC!"],
      ["=LET(rcx,1,rcx)", 1],
      ["=BYROW({1,2},LAMBDA(x,y,SUM(x)))", "#VALUE!"],
    ]);
  });
});

// Each binder with the name written at N; `zzname` is a name every binder accepts.
const BINDERS = [
  "=LET(N,3,N+1)",
  "=LAMBDA(N,N+1)(3)",
  "=LAMBDA(N,N)",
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
const NOT_ALLOWED = ["r", "C", "RC", "rc", "R7", "c3", "R1C1", "r12c4", "RC5", "R2C", "A1", "xfd12", "TRUE", "false", "1x", "9"];
const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MIN_LETTERS = 4;
const EXTRA_LETTERS = 3;
const DIGITS_BELOW = 100;
const HALF = 0.5;

/** A name of four or more letters, then maybe digits: never a cell reference in either notation, nor a function's name. */
function allowedName(random: Random): string {
  const letters = Array.from({ length: MIN_LETTERS + Math.floor(random() * EXTRA_LETTERS) }, () => pick(random, Array.from(LETTERS)));
  const name = `${letters.join("")}${random() < HALF ? String(Math.floor(random() * DIGITS_BELOW)) : ""}`;
  return functionRegistry.hasFunction(name) ? allowedName(random) : name;
}

const written = (binder: string, name: string): string => binder.replace(/\bN\b/g, name);
const baseSeed = Number(process.env.INVALID_NAME_SEED ?? Date.now() % 1_000_000);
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
