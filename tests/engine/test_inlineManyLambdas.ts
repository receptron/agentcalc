// The inliner walks a formula in a loop, so it passes more uncalled LAMBDAs than the stack has frames and still
// inlines a call written after them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { inlineLambdaCalls } from "../../src/engine/nameBinding.ts";

// Past the depth at which one stack frame per LAMBDA overflows a default Node stack.
const BEYOND_STACK_COUNT = 8000;

const lambdas = (count: number): string => Array.from({ length: count }, () => "LAMBDA(1)").join("+");

describe("many LAMBDAs before a call", () => {
  it("are walked without a stack frame each, to a call written after them", () => {
    const many = lambdas(BEYOND_STACK_COUNT);
    assert.equal(inlineLambdaCalls(`LAMBDA(x,x)(1)(${many}+LAMBDA(2)())`), `((1))(${many}+(2))`);
  });

  it("are not walked when the call before them is refused, which takes their call with it", () => {
    const many = lambdas(BEYOND_STACK_COUNT);
    assert.equal(inlineLambdaCalls(`LAMBDA(x,x)(1,2)(${many}+LAMBDA(2)())`), "(#VALUE!)");
  });

  it("leave the call's own error, which IFERROR catches", () => {
    const many = lambdas(BEYOND_STACK_COUNT);
    assert.equal(formulaValue(`=LAMBDA(x,x)(1,2)(${many})`), "#VALUE!");
    assert.equal(formulaValue(`=IFERROR(LAMBDA(x,x)(1,2)(${many}),7)`), 7);
    assert.equal(formulaValue(`=LAMBDA(x,42)(${many})`), 42);
    assert.equal(formulaValue(`=LAMBDA(x,LAMBDA(y,x))(1)(${many})`), 1);
  });
});
