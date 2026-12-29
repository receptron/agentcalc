// Which IF conditions a call decides ahead of its lift (ifDecisionsAhead.ts), and how they are written in: only a whole
// IF answering no reference, its condition one comparison of RAND() and number literals, before the first lifted
// call operand that may answer anew, with every other argument before it answering alike.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/functions/index.ts";
import { conditionsDecidedAhead, withConditionsDecided, type DecisionTests } from "../../src/engine/ifDecisionsAhead.ts";
import type { ArrayOperand, ArrayOperandKind } from "../../src/engine/arrayExpression.ts";
import { answersAlikeOnce } from "../../src/engine/liftedOnce.ts";
import { answersNoReference } from "../../src/engine/drawnChoiceText.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { rangeArgumentPlaces } from "../../src/engine/rangeArguments.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";

const answersNoWrittenReference = (text: string): boolean => answersNoReference(text, (name) => functionRegistry.isBuiltIn(name));

/** The tests the evaluator decides `call` with: its range places those of the function it names. */
function testsFor(call: string): DecisionTests {
  const open = call.indexOf("(");
  const argCount = open < 0 ? 0 : parseFunctionArgs(call.slice(open + 1, -1)).length;
  return {
    answersAlike: answersAlikeOnce,
    answersNoReference: answersNoWrittenReference,
    rangePlaces: rangeArgumentPlaces(call.slice(0, Math.max(open, 0)), argCount),
  };
}

const LATER = "INDEX(1+0*RAND()+{0},1)";

/** The operand `text`, of `kind`, where it is last written in `call`. */
function operandIn(call: string, text: string, kind: ArrayOperandKind = "call"): ArrayOperand {
  const start = call.lastIndexOf(text);
  assert.ok(start >= 0, `${text} is in ${call}`);
  return { kind, start, end: start + text.length, text };
}

/** The condition texts `call` decides ahead of its lift over `lifted`, the later drawing INDEX by default. */
const decided = (call: string, lifted: readonly ArrayOperand[] = [operandIn(call, LATER)]): string[] =>
  conditionsDecidedAhead(call, lifted, testsFor(call)).map(({ start, end }) => call.slice(start, end));

// Each call with the conditions it decides ahead of the later drawing INDEX.
const DECIDED: readonly (readonly [string, string[]])[] = [
  [`SMALL(IF(RAND()<0.5,{1;2},{3;4}),${LATER})`, ["RAND()<0.5"]],
  [`MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),${LATER})`, ["RAND()<0.5"]],
  [`MATCH(ABS(1),IF(0.5>RAND(),{1;2},{2;1}),${LATER})`, ["0.5>RAND()"]],
  [`SMALL( IF( RAND() >= 1E-1 ,{1;2},{3;4}) ,${LATER})`, ["RAND() >= 1E-1"]],
  [`SMALL((IF(RAND()<>-.5,{1;2},{3;4})),${LATER})`, ["RAND()<>-.5"]],
  [`SMALL(IF(RAND()=RAND(),{1;2}),${LATER})`, ["RAND()=RAND()"]],
  [`SMALL(if(rand()<=0.5,"a",),${LATER})`, ["rand()<=0.5"]],
  [`F(IF(RAND()<0.5,1,2),IF(RAND()<0.2,3,4),${LATER})`, ["RAND()<0.5", "RAND()<0.2"]],
  [`SMALL(IF(RAND()<1E308,1,2),${LATER})`, ["RAND()<1E308"]],
  [`VLOOKUP(1,IF(RAND()<0.5,{1,7;2,8},{3,7;4,8}),ABS(${LATER}),FALSE)`, ["RAND()<0.5"]],
];

// Another choice, or an IF the rule does not permit: nothing is decided ahead.
const UNDECIDED: readonly string[] = [
  `SMALL(CHOOSE(1+(RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IFS(RAND()<0.5,{1;2},TRUE,{3;4}),${LATER})`,
  `SMALL(IFERROR(IF(RAND()<0.5,{1;2}),0),${LATER})`,
  `SMALL(XIF(RAND()<0.5,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()*2<1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RANDBETWEEN(1,2)<2,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(NOT(RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IF((RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<A1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(0.2<0.5,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5<1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND(),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2}+RAND(),{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,A1:A2,{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,LET(x,1,x),{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2},{3;4})+0,${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2},{3;4}) IF(TRUE,1),${LATER})`,
  `SMALL(IF(RAND()<1E309,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(-1E309>RAND(),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,1,2,3),${LATER})`,
  `SMALL(IF(RAND()<0.5),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,1,3),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{1;2}),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{1;2},),${LATER})`,
  `COUNTIF(IF(RAND()<0.5,1,3),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),${LATER}+RAND()*0)`,
];

describe("conditionsDecidedAhead", () => {
  it("decides a drawing IF condition written before a later drawing call operand", () => {
    DECIDED.forEach(([call, expected]) => assert.deepEqual(decided(call), expected, call));
  });

  it("decides nothing for another choice, or another condition", () => {
    UNDECIDED.forEach((call) => assert.deepEqual(decided(call), [], call));
  });

  it("decides nothing where another argument before the later operand may answer anew", () => {
    [`F(RAND(),IF(RAND()<0.5,1,2),${LATER})`, `F(IF(RAND()<0.5,1,2),NOW(),${LATER})`, `F(IF(RAND()<0.5,1,2),CHOOSE(1,RAND()),${LATER})`].forEach((call) =>
      assert.deepEqual(decided(call), [], call),
    );
    const settled = `F(1,"a",{1;2},SORT(1),IF(RAND()<0.5,1,2),${LATER})`;
    assert.deepEqual(decided(settled), ["RAND()<0.5"]);
  });

  it("decides nothing without a later lifted call operand that may answer anew, first in written order", () => {
    const call = `SMALL(IF(RAND()<0.5,{1;2},{3;4}),${LATER})`;
    assert.deepEqual(decided(call, []), []);
    assert.deepEqual(decided(call, [operandIn(call, "{3;4}", "constant")]), []);
    assert.deepEqual(
      decided(`SMALL(IF(RAND()<0.5,{1;2},{3;4}),INDEX(1+{0},1))`, [operandIn("SMALL(IF(RAND()<0.5,{1;2},{3;4}),INDEX(1+{0},1))", "INDEX(1+{0},1)")]),
      [],
    );
    const lifted = `SMALL(IF(RAND()<0.5,{1;2},{3;4}),${LATER})`;
    assert.deepEqual(decided(lifted, [operandIn(lifted, "IF(RAND()<0.5,{1;2},{3;4})"), operandIn(lifted, LATER)]), []);
    const drawnFirst = `F(IF(RAND()<0.5,1,2),${LATER},INDEX(RAND()+{0},1))`;
    assert.deepEqual(decided(drawnFirst, [operandIn(drawnFirst, "INDEX(RAND()+{0},1)"), operandIn(drawnFirst, LATER)]), ["RAND()<0.5"]);
    const inside = `F(IF(RAND()<0.5,1,2)+${LATER})`;
    assert.deepEqual(decided(inside), []);
  });

  it("decides nothing for text that is not one call", () => {
    ["", "SMALL"].forEach((call) => assert.deepEqual(decided(call, []), [], call));
    [`SMALL(IF(RAND()<0.5,1,2),${LATER})+1`, `(SMALL(IF(RAND()<0.5,1,2),${LATER}))`, `SMALL(IF(RAND()<0.5,1,2),${LATER}`].forEach((call) =>
      assert.deepEqual(decided(call), [], call),
    );
  });
});

describe("withConditionsDecided", () => {
  it("writes each condition as the logical decided for it", () => {
    const call = `F(IF(RAND()<0.5,1,2),IF(RAND()<0.2,3,4),${LATER})`;
    const spans = conditionsDecidedAhead(call, [operandIn(call, LATER)], testsFor(call));
    assert.equal(withConditionsDecided(call, spans, [true, false]), `F(IF(TRUE,1,2),IF(FALSE,3,4),${LATER})`);
    assert.equal(withConditionsDecided(call, spans, [false]), `F(IF(FALSE,1,2),IF(FALSE,3,4),${LATER})`);
  });

  it("leaves the call as written without a condition", () => {
    assert.equal(withConditionsDecided("SMALL({1;2},1)", [], []), "SMALL({1;2},1)");
    assert.equal(withConditionsDecided("", [], [true]), "");
  });
});
