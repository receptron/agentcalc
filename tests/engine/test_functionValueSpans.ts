/** Which function values `functionValueUsesWritten` writes as #VALUE!: the outermost of those used as values, found
 *  through the brackets around each one (its call and the argument it is, a LET or LAMBDA binding its name), and the
 *  same answer for a formula of thousands of them. Rerun the generated part with FUNCTION_VALUE_SPAN_SEED=<seed>. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionValueUsesWritten } from "../../src/engine/functionValues.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const FUNCTIONS = new Set(["SUM", "ABS", "MAX"]);
const isFunctionName = (name: string): boolean => FUNCTIONS.has(name.toUpperCase());
const written = (text: string): string => functionValueUsesWritten(text, isFunctionName);

const SEED = Number(process.env["FUNCTION_VALUE_SPAN_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 3000;
const DEEPEST = 3;
const MANY = 20_000;
const LEAVES = ["1", "x", "A1", '"SUM(x)"', "SUM", "abs", "LAMBDA(1)", "LAMBDA(x,x)", "(MAX)", "{1,2}"];
const CALLEES = ["SUM", "IF", "CHOOSE", "INDEX", "MAP", "GROUPBY", "HSTACK", "IFS", "MAX", "f"];
const SPACES = ["", "", " ", "\u3000"];

/** A formula text of nested calls, operators, brackets, LETs and LAMBDAs over function values. */
function drawnText(random: Random, depth = 0): string {
  const part = (): string => drawnText(random, depth + 1);
  const choice = random();
  if (depth >= DEEPEST || choice < 0.3) return pick(random, LEAVES);
  if (choice < 0.5) return `${part()}${pick(random, SPACES)}${pick(random, ["+", "&", ",", "*"])}${part()}`;
  if (choice < 0.6) return `(${pick(random, SPACES)}${part()})`;
  if (choice < 0.7) return `LET(${pick(random, ["a", "sum"])},${part()},${part()})`;
  if (choice < 0.8) return `LAMBDA(${pick(random, ["x", "max"])},${part()})`;
  return `${pick(random, CALLEES)}(${[part(), part(), part()].slice(0, 1 + Math.floor(random() * 3)).join(",")})`;
}

const many = (count: number, item: string, separator: string): string => Array.from({ length: count }, () => item).join(separator);

describe("function values used as values", () => {
  it("writes the outermost of nested uses, each sibling inside one left to it", () => {
    assert.equal(written("LAMBDA(x,SUM+ABS)+1"), "#VALUE!+1");
    assert.equal(written("(LAMBDA(x,SUM+ABS))&2"), "#VALUE!&2");
    assert.equal(written("LET(a,1,(SUM+a))+SUM"), "LET(a,1,(#VALUE!+a))+#VALUE!");
    assert.equal(written("((SUM))+ ( (ABS) )"), "#VALUE!+ #VALUE!");
  });
  it("reads the argument a value is by the commas before it", () => {
    assert.equal(written("GROUPBY(A1:A3,B1:B3,HSTACK(SUM,MAX))"), "GROUPBY(A1:A3,B1:B3,HSTACK(SUM,MAX))");
    assert.equal(written("GROUPBY(A1:A3,HSTACK(SUM,MAX),B1:B3)"), "GROUPBY(A1:A3,HSTACK(#VALUE!,#VALUE!),B1:B3)");
    assert.equal(written("IFS(TRUE,SUM,FALSE,ABS)"), "IFS(TRUE,SUM,FALSE,ABS)");
    assert.equal(written("IFS(SUM,1)"), "IFS(#VALUE!,1)");
    assert.equal(written("CHOOSE(1,SUM,ABS)+MAX"), "CHOOSE(1,SUM,ABS)+#VALUE!");
    assert.equal(written("INDEX(SUM,1)&INDEX(1,SUM)"), "INDEX(SUM,1)&INDEX(1,#VALUE!)");
    assert.equal(written("MAX( SUM ,\u3000ABS )"), "MAX( #VALUE! ,\u3000#VALUE! )");
  });
  it("leaves a name a LET binds further out, past brackets between", () => {
    assert.equal(written("LET(sum,1,LET(b,2,(SUM+b)))"), "LET(sum,1,LET(b,2,(SUM+b)))");
  });
  it("answers alike for thousands of them, side by side or as one call's arguments", () => {
    assert.equal(written(many(MANY, "LAMBDA(1)", "+")), many(MANY, "#VALUE!", "+"));
    assert.equal(written(`SUM(${many(MANY, "LAMBDA(1)", ",")})`), `SUM(${many(MANY, "#VALUE!", ",")})`);
    assert.equal(written(`MAX(${many(MANY, "SUM", ",")})`), `MAX(${many(MANY, "#VALUE!", ",")})`);
    assert.equal(written(many(MANY, "(LAMBDA(1))", "+")), many(MANY, "#VALUE!", "+"));
    const kept = `GROUPBY(A1:A3,B1:B3,HSTACK(${many(MANY, "SUM", ",")}))`;
    assert.equal(written(kept), kept);
  });
  it(`leaves nothing for a second pass to write, on generated formulas (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const once = written(drawnText(random));
      assert.equal(written(once), once, once);
    });
  });
});
