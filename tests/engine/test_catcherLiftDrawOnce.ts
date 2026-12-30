// A catcher lifted over a drawing call inside its first argument draws that call once, as the same call bound by LET
// does (#956); liftDrawHold.ts decides where the lift's draw is held.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, FormulaValue, StoredCellValue } from "../../src/engine/types.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { heldLiftDraws, withLiftDrawsHeld, type LiftRead } from "../../src/engine/liftDrawHold.ts";
import { isSpreadsheetErrorValue, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 blank, A3 = 3: the formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [3]];
const SCRIPT = [0.3, 0.8, 0.5];
const REDUCE_DRAW = "REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))";

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const drawn = (formula: string): { answer: CellValue; draws: number } => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valueBelow(ROWS, formula));
  return { answer: shown(answer), draws };
};

describe("a catcher lifted over a drawing call inside its first argument", () => {
  it("draws it once where it catches it, as the issue's sheet shows", () => {
    const cases: readonly (readonly [string, unknown])[] = [
      ["=IFERROR(RANDARRAY(1)/0,A1)", 1],
      ["=IFNA(RANDARRAY(1)*NA(),5)", 5],
      ["=SUM(IFERROR(RANDARRAY(1)/0,A1):A3)", "#VALUE!"],
      [`=IFERROR(${REDUCE_DRAW}/0,A1)`, 1],
      [`=SUM(IFERROR(${REDUCE_DRAW}/0,A1):A3)`, "#VALUE!"],
    ];
    cases.forEach(([formula, answer]) => assert.deepEqual(drawn(formula), { answer, draws: 1 }, formula));
  });

  it("draws as the same call bound by LET, caught or not, and answers as it where neither shape nor a range is asked", () => {
    const operands = ["RANDARRAY(1)", "RANDARRAY(1,1,1,9,TRUE)", REDUCE_DRAW, "SORT(RANDARRAY(1))", "RANDARRAY(0)"];
    const firsts = ["X/0", "X*2", "-X", "( X )/0", 'X&""', "X*NA()", "RAND()+X/0", "X>0.5", "X:A3", "X/A2"];
    const fallbacks = ["A1", "5", "RAND()", "A1:A2", "", "RANDARRAY(1)", "RANDARRAY(1)*2"];
    const wraps = ["W", "SUM(W:A3)", "SUM(A1:W)", "TYPE(W)", "ROWS(W)", "W+0", "IFERROR(W,9)"];
    const valueWraps = new Set(["W", "W+0", "IFERROR(W,9)"]);
    operands.forEach((operand) =>
      firsts.forEach((first) =>
        fallbacks.forEach((fallback) =>
          wraps.forEach((wrap) => {
            const call = (bound: string): string => wrap.replace("W", `IFERROR(${first.replace("X", bound)},${fallback})`);
            const [lifted, bound] = [drawn(`=${call(operand)}`), drawn(`=LET(h,${operand},${call("h")})`)];
            assert.equal(lifted.draws, bound.draws, call(operand));
            if (valueWraps.has(wrap)) assert.deepEqual(lifted.answer, bound.answer, call(operand));
          }),
        ),
      ),
    );
  });
});

const operandIn = (call: string, text: string, from = 0): ArrayOperand => {
  const start = call.indexOf(text, from);
  return { kind: "call", start, end: start + text.length, text };
};
const readOf = (text: string, place = 0, drew = true, value: FormulaValue = 0.5): LiftRead => ({ text, place, value, drew, handed: false });

/** What `heldLiftDraws` holds for the catcher `call` whose lift read `text`, its only operand, and drew. */
const heldFor = (call: string, text: string, name = "IFERROR"): ReturnType<typeof heldLiftDraws> =>
  heldLiftDraws(name, call, [operandIn(call, text)], [readOf(text)]);

describe("heldLiftDraws holding", () => {
  it("holds a drawing call standing short of a catcher's whole argument", () => {
    const call = "IFERROR(RANDARRAY(1)/0,A1)";
    assert.deepEqual(heldFor(call, "RANDARRAY(1)"), [{ operand: operandIn(call, "RANDARRAY(1)"), value: 0.5 }]);
    assert.equal(heldFor("IFNA(RANDARRAY(1)*NA(),5)", "RANDARRAY(1)", "IFNA").length, 1);
    assert.equal(heldFor(" IFERROR( (RANDARRAY(1)) /0 , A1)", "RANDARRAY(1)").length, 1);
    assert.equal(heldFor(`IFERROR(${REDUCE_DRAW}/0,A1)`, REDUCE_DRAW).length, 1);
    assert.equal(heldFor("IFERROR(1/0,RANDARRAY(1)*2)", "RANDARRAY(1)").length, 1);
  });

  it("holds every drawing operand, a whole argument too, once one stands short of its argument", () => {
    const call = "IFERROR(RANDARRAY(1)/0,RANDARRAY(1))";
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, "RANDARRAY(1)", call.indexOf(","))];
    const held = heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(1)", 0), readOf("RANDARRAY(1)", 1, true, 0.25)]);
    assert.deepEqual(
      held.map(({ operand, value }) => [operand.start, value]),
      [
        [operands[0]?.start, 0.5],
        [operands[1]?.start, 0.25],
      ],
    );
    const holds = ["LET.VALUE(1)", "LET.VALUE(2)"];
    assert.equal(
      withLiftDrawsHeld(call, held, () => holds.shift() ?? ""),
      "IFERROR(LET.VALUE(2)/0,LET.VALUE(1))",
    );
  });

  it("holds the value as the lift read it, an error and a one-cell table included", () => {
    const call = "IFERROR(RANDARRAY(0)/0,A1)";
    const operands = [operandIn(call, "RANDARRAY(0)")];
    [spreadsheetError("#CALC!"), [[0.5]]].forEach((value) =>
      assert.deepEqual(heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(0)", 0, true, value)])[0]?.value, value),
    );
  });
});

describe("heldLiftDraws refusing", () => {
  it("refuses every other catcher shape", () => {
    const refused: readonly (readonly [string, string, string?])[] = [
      ["IFERROR(RANDARRAY(1),A1)", "RANDARRAY(1)"],
      ["IFERROR((RANDARRAY(1)),A1)", "RANDARRAY(1)"],
      ["IFERROR(1/0,RANDARRAY(1))", "RANDARRAY(1)"],
      ["IFERROR(OFFSET(A1,RANDBETWEEN(0,1),0)+0,A1)", "OFFSET(A1,RANDBETWEEN(0,1),0)"],
      ["IFERROR(INDEX(A1:A3,RANDBETWEEN(1,3))/0,A1)", "INDEX(A1:A3,RANDBETWEEN(1,3))"],
      ["IFERROR(LET(n,1,RANDARRAY(n))/0,A1)", "LET(n,1,RANDARRAY(n))"],
      ["IFERROR(SPARKLINE(RANDARRAY(1))/0,A1)", "SPARKLINE(RANDARRAY(1))"],
      ["IFERROR(DSUM(A1:A3,1,RANDARRAY(1))/0,A1)", "DSUM(A1:A3,1,RANDARRAY(1))"],
      ["IFERROR(RANDARRAY(1)/0)", "RANDARRAY(1)"],
      ["IFERROR(RANDARRAY(1)/0,A1,A2)", "RANDARRAY(1)"],
      ["IF(RANDARRAY(1)>0.5,1,2)", "RANDARRAY(1)", "IF"],
      ["SUM(RANDARRAY(1)/0,A1)", "RANDARRAY(1)", "SUM"],
      ["IFERROR(RANDARRAY(1)/0,A1", "RANDARRAY(1)"],
      ["", "RANDARRAY(1)"],
    ];
    refused.forEach(([call, text, name]) => assert.deepEqual(heldFor(call, text, name), [], call));
  });

  it("refuses where no read drew, a read was handed, a drawing one is refused, or a read names no operand there", () => {
    const call = "IFERROR(RANDARRAY(1)/SEQUENCE(1)/OFFSET(A1,RANDBETWEEN(0,1),0),A1)";
    const offset = "OFFSET(A1,RANDBETWEEN(0,1),0)";
    const operands = [operandIn(call, "RANDARRAY(1)"), operandIn(call, "SEQUENCE(1)"), operandIn(call, offset)];
    const undrawn = readOf("SEQUENCE(1)", 1, false);
    const refusedReads: readonly (readonly LiftRead[])[] = [
      [],
      [undrawn],
      [readOf("RANDARRAY(1)"), { ...undrawn, handed: true }],
      [readOf("RANDARRAY(1)"), readOf(offset, 2)],
      [readOf("RANDARRAY(2)")],
      [readOf("RANDARRAY(1)", 1)],
      [readOf("RANDARRAY(1)", 3)],
    ];
    refusedReads.forEach((reads) => assert.deepEqual(heldLiftDraws("IFERROR", call, operands, reads), [], JSON.stringify(reads)));
    assert.equal(heldLiftDraws("IFERROR", call, [{ ...operandIn(call, "RANDARRAY(1)"), kind: "range" }], [readOf("RANDARRAY(1)")]).length, 0);
    assert.equal(heldLiftDraws("IFERROR", call, operands, [readOf("RANDARRAY(1)"), undrawn]).length, 1);
  });
});
