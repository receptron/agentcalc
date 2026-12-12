// A function's name given where a LAMBDA is taken (Excel's eta-reduced LAMBDA, `=BYROW(A1:B2,SUM)`):
// called with the values the LAMBDA would be given, or #VALUE! when the function cannot take that many.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionRegistry } from "../../src/engine/registry.ts";
import { takesArgumentCount } from "../../src/engine/functionArity.ts";
import { bareName } from "../../src/engine/nameBinding.ts";
import { isEngineName } from "../../src/engine/boundNames.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const spilled = (formula: string) => spilledBeside(formula, [[""]]);
const VALUE = [["#VALUE!"]];

describe("takesArgumentCount", () => {
  it("reads the registered bounds, a missing one being no bound", () => {
    assert.equal(takesArgumentCount({ minArgs: 2, maxArgs: 3 }, 1), false);
    assert.equal(takesArgumentCount({ minArgs: 2, maxArgs: 3 }, 2), true);
    assert.equal(takesArgumentCount({ minArgs: 2, maxArgs: 3 }, 4), false);
    assert.equal(takesArgumentCount({}, 0), true);
    assert.equal(takesArgumentCount({ minArgs: 1 }, 99), true);
    assert.equal(takesArgumentCount({ maxArgs: 0 }, 1), false);
  });
});

describe("a function's name as the function argument", () => {
  it("in each function that takes a LAMBDA", () => {
    assert.deepEqual(spilled("=MAP({1,-2},ABS)"), [[1, 2]]);
    assert.deepEqual(spilled("=MAP({1,2},{3,4},POWER)"), [[1, 16]]);
    assert.deepEqual(spilled("=BYROW({1,2;3,4},SUM)"), [[3], [7]]);
    assert.deepEqual(spilled("=BYCOL({1,2;3,4},MAX)"), [[3, 4]]);
    assert.deepEqual(spilled("=REDUCE(0,{1,2,3},SUM)"), [[6]]);
    assert.deepEqual(spilled("=SCAN(0,{1,2,3},SUM)"), [[1, 3, 6]]);
    assert.deepEqual(spilled("=MAKEARRAY(2,2,PRODUCT)"), [
      [1, 2],
      [2, 4],
    ]);
    assert.deepEqual(spilled("=GROUPBY({1;2},{3;4},SUM,0,0)"), [
      [1, 3],
      [2, 4],
    ]);
    assert.deepEqual(spilled("=ROLLING({1,2,3},2,SUM)"), [["#N/A", 3, 5]]);
  });

  it("bound to a name by LET, or given to a LAMBDA, and called by that name", () => {
    assert.deepEqual(spilled("=LET(f,SUM,MAP({1,2},f))"), [[1, 2]]);
    assert.deepEqual(spilled("=LET(f,SUM,f(1,2))"), [[3]]);
    assert.deepEqual(spilled("=LET(f,SUM,g,f,REDUCE(0,{1,2},g))"), [[3]]);
    assert.deepEqual(spilled("=LAMBDA(g,MAP({1,-2},g))(ABS)"), [[1, 2]]);
    assert.deepEqual(spilled("=LAMBDA(g,g(-3))(ABS)"), [[3]]);
    assert.deepEqual(spilled("=LET(f,IF,MAP({1},f))"), VALUE);
  });

  it("calls a name bound to anything else as Excel does: a value called is #VALUE!, a reference #REF!", () => {
    assert.deepEqual(spilled("=LET(x,5,x(2))"), [["#VALUE!"]]);
    assert.deepEqual(spilled("=LAMBDA(g,g(2))(B9)"), [["#REF!"]]);
  });

  it("written in lower case", () => {
    assert.deepEqual(spilled("=MAP({4,9},sqrt)"), [[2, 3]]);
  });

  it("is #VALUE! when the function cannot take that many arguments, or is no function", () => {
    [
      "=GROUPBY({1;2},{3;4},VLOOKUP)",
      "=ROLLING({1,2,3},2,IF)",
      "=MAP({1,2},IF)",
      "=REDUCE(0,{1,2},ABS)",
      "=MAKEARRAY(2,2,ABS)",
      "=MAP({1,2},NOPE)",
      "=MAP({1,2},A1)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), VALUE, formula));
  });

  it("is a formula Excel cannot read when a bracketed function name misses its closing bracket", () => {
    assert.deepEqual(spilled("=MAP({1,2},(SUM)"), [["#ERROR!"]]);
  });
});

// Functions whose answer changes from call to call; those only the engine itself writes are left out too, as a
// formula typing one answers #NAME?. LAMBDA by name is given values as its parameters, which are not names
// (#531), so it is checked on its own below.
const LEFT_OUT = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY", "LAMBDA"]);

describe("every registered function", () => {
  const names = functionRegistry
    .getAllFunctions()
    .map((definition) => definition.name)
    .filter((name) => !LEFT_OUT.has(name) && !isEngineName(name));

  it("answers by name what the LAMBDA calling it answers, or #VALUE! when it cannot take the arguments", () => {
    names.forEach((name) => {
      const definition = functionRegistry.get(name) ?? {};
      const one = takesArgumentCount(definition, 1) ? spilled(`=MAP({1,-2.5,"ab"},LAMBDA(a,${name}(a)))`) : VALUE;
      assert.deepEqual(spilled(`=MAP({1,-2.5,"ab"},${name})`), one, `${name} with one argument`);
      const two = takesArgumentCount(definition, 2) ? spilled(`=MAKEARRAY(2,2,LAMBDA(x,y,${name}(x,y)))`) : VALUE;
      assert.deepEqual(spilled(`=MAKEARRAY(2,2,${name})`), two, `${name} with two arguments`);
    });
  });
});

describe("LAMBDA by name", () => {
  it("is #NAME?: the values it is given are not parameter names", () => {
    assert.deepEqual(spilled("=MAKEARRAY(2,2,LAMBDA)"), [
      ["#NAME?", "#NAME?"],
      ["#NAME?", "#NAME?"],
    ]);
  });
});

describe("bareName", () => {
  it("is the name alone or in one pair of brackets, and null for anything else", () => {
    assert.equal(bareName("SUM"), "SUM");
    assert.equal(bareName(" ( sum ) "), "sum");
    ["(SUM", "SUM)", "((SUM))", "SUM(1)", "A1:A2", "", "1"].forEach((text) => assert.equal(bareName(text), null, text));
  });
});
