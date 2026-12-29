// Which IF conditions a call decides ahead of its lift (ifDecisionsAhead.ts), and how they are written in. The rule is a
// list of what is permitted and rejects some formulas that would be safe, on purpose: a permitted call; an IF written
// whole as `IF(condition, array, array)`, its condition one comparison of RAND() and finite number literals, its arrays
// constants of one shape; before the call's only lifted operand, a whole argument written once that cannot fail; and
// every other argument answering alike.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/functions/index.ts";
import { conditionsDecidedAhead, undecidedArgumentsOf, withConditionsDecided, type DecisionTests } from "../../src/engine/ifDecisionsAhead.ts";
import type { ArrayOperand, ArrayOperandKind } from "../../src/engine/arrayExpression.ts";
import { answersAlikeOnce } from "../../src/engine/liftedOnce.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";

const TESTS: DecisionTests = { answersAlike: answersAlikeOnce };

const LATER = "INDEX(1+0*RAND()+{0},1)";
const TABLE = "IF(RAND()<0.5,{1;2},{3;4})";

/** The operand `text`, of `kind`, where it is last written in `call`. */
function operandIn(call: string, text: string, kind: ArrayOperandKind = "call"): ArrayOperand {
  const start = call.lastIndexOf(text);
  assert.ok(start >= 0, `${text} is in ${call}`);
  return { kind, start, end: start + text.length, text };
}

/** The operand the call lifts in these cases: the later drawing INDEX where it is written, else the last argument. */
function liftedIn(call: string): ArrayOperand[] {
  if (call.includes(LATER)) return [operandIn(call, LATER)];
  const last = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1))
    .at(-1)
    ?.trim();
  return last && call.includes(last) ? [operandIn(call, last)] : [];
}

/** The condition texts `call` decides ahead of its lift over `lifted`. */
const decided = (call: string, lifted: readonly ArrayOperand[] = liftedIn(call)): string[] =>
  conditionsDecidedAhead(call, lifted, TESTS).map(({ start, end }) => call.slice(start, end));

// Each call with the conditions it decides ahead of the later drawing INDEX.
const DECIDED: readonly (readonly [string, string[]])[] = [
  [`SMALL(${TABLE},${LATER})`, ["RAND()<0.5"]],
  [`MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),${LATER})`, ["RAND()<0.5"]],
  [`MATCH(ABS(1),IF(0.5>RAND(),{1;2},{2;1}),${LATER})`, ["0.5>RAND()"]],
  [`SMALL( IF( RAND() >= 1E-1 ,{1;2},{3;4}) ,${LATER})`, ["RAND() >= 1E-1"]],
  [`SMALL((IF(RAND()<>-.5,{1;2},{3;4})),${LATER})`, ["RAND()<>-.5"]],
  [`SMALL(IF(RAND()=RAND(),{1;2},{3;4}),${LATER})`, ["RAND()=RAND()"]],
  [`SMALL(if(rand()<=0.5,{"a;b",1},{"c",2}),${LATER})`, ["rand()<=0.5"]],
  [`SMALL(IF(RAND()<1E308,{1;2},{3;4}),${LATER})`, ["RAND()<1E308"]],
  [`VLOOKUP(1,IF(RAND()<0.5,{1,7;2,8},{3,7;4,8}),${LATER},FALSE)`, ["RAND()<0.5"]],
  [`VLOOKUP(IF(RAND()<0.5,{1},{2}),IF(RAND()<0.2,{1,7;2,8},{3,7;4,8}),${LATER},FALSE)`, ["RAND()<0.5", "RAND()<0.2"]],
  [`LARGE(${TABLE},SORT(2+0*RAND()))`, ["RAND()<0.5"]],
  [`PERCENTILE.INC(${TABLE},SORT(-(0*RAND())*(1)))`, ["RAND()<0.5"]],
  [`xmatch(1,${TABLE},index({1;2}+0*RAND(),0))`, ["RAND()<0.5"]],
];

// Another choice, or an IF or a call the rule does not permit: nothing is decided ahead.
const UNDECIDED: readonly string[] = [
  `SMALL(CHOOSE(1+(RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IFS(RAND()<0.5,{1;2},TRUE,{3;4}),${LATER})`,
  `SMALL(IFERROR(${TABLE},0),${LATER})`,
  `SMALL(XIF(RAND()<0.5,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()*2<1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RANDBETWEEN(1,2)<2,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(NOT(RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IF((RAND()<0.5),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<A1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(0.2<0.5,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5<1,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND(),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<1E309,{1;2},{3;4}),${LATER})`,
  `SMALL(IF(-1E309>RAND(),{1;2},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2},{3;4},{5;6}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2},),${LATER})`,
  `SMALL(IF(RAND()<0.5),${LATER})`,
  `SMALL(IF(RAND()<0.5,1,2),${LATER})`,
  `SMALL(IF(RAND()<0.5,TRUE,{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2}+RAND(),{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,A1:A2,{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2},{3,4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1,2;3,4},{3;4}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1,2;3},{3,4;5,6}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{{1}},{{2}}),${LATER})`,
  `SMALL(${TABLE}+0,${LATER})`,
  `SMALL(${TABLE} IF(TRUE,1),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),${LATER}+RAND()*0)`,
  `MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),${LATER}/0)`,
  `MATCH(1,IF(RAND()<0.5,{1;2},{2;1}),ABS(${LATER}))`,
  `MATCH(1,IF(RAND()<0.5,{A2},{3}),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{1+2},{3}),${LATER})`,
  `MATCH(1,IF(RAND()<0.5,{RAND()},{3}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1,2;3,4}+RAND()+{5,6;7,8},{3,4;5,6;7,8}),${LATER})`,
  `SMALL(IF(RAND()<0.5,{1;2,RAND()},{3;4}),${LATER})`,
  `INDEX(${TABLE},${LATER})`,
  `INDEX(${TABLE},${LATER},1+0*RAND())`,
  `F(${TABLE},${LATER})`,
  `SUM(${TABLE},${LATER})`,
  `MATCH(RAND(),${TABLE},${LATER})`,
  `MATCH(CHOOSE(1,RAND()),${TABLE},${LATER})`,
  `VLOOKUP(1,${TABLE},${LATER},INDEX(RAND()+{0},1)>0)`,
  `SMALL(${TABLE}+${LATER},1)`,
  `SMALL(${TABLE},SORT(RAND()/0))`,
  `SMALL(${TABLE},SORT(1/(RAND()<0.5)))`,
  `SMALL(${TABLE},SORT(INT(2-2*RAND())))`,
  `SMALL(${TABLE},SORT(1E16*RAND()))`,
  `SMALL(${TABLE},SORT(1+0*RAND()+{1;2}*{3,4}))`,
  `SMALL(${TABLE},SORT(1+0*RAND()*(1))`,
  `SMALL(${TABLE},SORT((1+0*RAND()))`,
  `SMALL(${TABLE},SORT(1+0*RAND()+A1))`,
  `SMALL(${TABLE},SORT(1 2*RAND()))`,
  `SMALL(${TABLE},SORT(*RAND()))`,
  `SMALL(${TABLE},SORT(1+0*RAND(),1))`,
  `SMALL(${TABLE},INDEX(1+0*RAND()+{0},2))`,
  `SMALL(${TABLE},INDEX(1+0*RAND()+{0}))`,
  `SMALL(${TABLE},SORT(${Array.from({ length: 17 }, () => "1").join("*")}*RAND()))`,
];

describe("conditionsDecidedAhead", () => {
  it("decides a drawing IF condition written before a later drawing call operand", () => {
    DECIDED.forEach(([call, expected]) => assert.deepEqual(decided(call), expected, call));
  });

  it("decides nothing for another choice, another IF, or another argument that may answer anew", () => {
    UNDECIDED.forEach((call) => assert.deepEqual(decided(call), [], call));
  });

  it("decides nothing without one lifted call operand that may answer anew", () => {
    const call = `SMALL(${TABLE},${LATER})`;
    assert.deepEqual(decided(call, []), []);
    assert.deepEqual(decided(call, [operandIn(call, "{3;4}", "constant")]), []);
    const settled = `SMALL(${TABLE},INDEX(1+{0},1))`;
    assert.deepEqual(decided(settled, [operandIn(settled, "INDEX(1+{0},1)")]), []);
    assert.deepEqual(decided(call, [operandIn(call, TABLE), operandIn(call, LATER)]), []);
    const failing = `MATCH(SORT(1/0),${TABLE},${LATER})`;
    assert.deepEqual(decided(failing, [operandIn(failing, "SORT(1/0)"), operandIn(failing, LATER)]), []);
  });

  it("decides nothing for text that is not one call", () => {
    ["", "SMALL"].forEach((call) => assert.deepEqual(decided(call, []), [], call));
    [`SMALL(${TABLE},${LATER})+1`, `(SMALL(${TABLE},${LATER}))`, `SMALL(${TABLE},${LATER}`].forEach((call) => assert.deepEqual(decided(call), [], call));
  });
});

describe("withConditionsDecided", () => {
  it("writes each condition as the logical decided for it", () => {
    const call = `MATCH(IF(RAND()<0.5,{1},{2}),IF(RAND()<0.2,{3;4},{4;3}),${LATER})`;
    const spans = conditionsDecidedAhead(call, [operandIn(call, LATER)], TESTS);
    assert.equal(withConditionsDecided(call, spans, [true, false]), `MATCH(IF(TRUE,{1},{2}),IF(FALSE,{3;4},{4;3}),${LATER})`);
    assert.equal(withConditionsDecided(call, spans, [false]), `MATCH(IF(FALSE,{1},{2}),IF(FALSE,{3;4},{4;3}),${LATER})`);
  });

  it("leaves the call as written without a condition", () => {
    assert.equal(withConditionsDecided("SMALL({1;2},1)", [], []), "SMALL({1;2},1)");
    assert.equal(withConditionsDecided("", [], [true]), "");
  });
});

describe("undecidedArgumentsOf", () => {
  it("names the arguments a call written whole reads as a range", () => {
    assert.deepEqual(undecidedArgumentsOf(`COUNTBLANK(SMALL(${TABLE},${LATER}))`), [`SMALL(${TABLE},${LATER})`]);
    assert.deepEqual(undecidedArgumentsOf(` countblank( A1:A3 ) `), ["A1:A3"]);
    assert.deepEqual(undecidedArgumentsOf(`(COUNTBLANK(SMALL(${TABLE},${LATER})+0))`), [`SMALL(${TABLE},${LATER})+0`]);
    assert.deepEqual(undecidedArgumentsOf(`MATCH(1,${TABLE},${LATER})`), [TABLE]);
    assert.deepEqual(undecidedArgumentsOf(`XLOOKUP(1,A1:A2,B1:B2,42)`), ["A1:A2", "B1:B2"]);
    assert.deepEqual(undecidedArgumentsOf(`SUMIFS(A1:A2,B1:B2,1)`), ["A1:A2", "B1:B2"]);
  });

  it("names none for any other formula", () => {
    ["", "COUNTBLANK", `COUNTBLANK(A1)+1`, `COUNTBLANK(A1`, `SMALL(${TABLE},${LATER})`, `ABS(${TABLE})`, `XCOUNTBLANK(A1)`].forEach((formula) =>
      assert.deepEqual(undecidedArgumentsOf(formula), [], formula),
    );
  });
});
