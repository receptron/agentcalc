// A formula as long as Excel accepts (8192 characters) may chain thousands of operators: `1^1^…^1`, `1&1&…&1`,
// `1+1+…+1`. Each answers its value, where a chain of a few thousand overflowed the stack (#ERROR!): the operator
// readers now read a chain in a loop, a chain of `^` is not handed to JavaScript, and the operands of a chain of `&`
// are handed to it one at a time rather than as one join nested in the next. Then the same rules on short chains both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { arithmeticOutcome } from "../../src/engine/arithmeticOrder.ts";
import { POWER_CALL } from "../../src/engine/powerOperator.ts";
import { joinedOperands } from "../../src/engine/concatPrecedence.ts";
import { evaluateConcat } from "../../src/engine/validatedExpression.ts";
import { MAX_TEXT_LENGTH } from "../../src/engine/textLengthCap.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { isFormulaError } from "../../src/engine/formulaError.ts";
import { AT_ONCE } from "./rawCellSheets.ts";

// The most operands a formula of Excel's longest length can chain with one-character operands and operators.
const MOST_OPERANDS = 4096;
// The sum #502 reported, longer than a formula Excel accepts, read past the old recursion's depth.
const LONGEST_SUM = 10_000;

/** A1's answer on a sheet holding `formula` there and `rows` below it. */
function answerOf(formula: string, rows: (string | number)[][] = []): CellValue | undefined {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }], ...rows] }]);
  return sheet?.data[0]?.[0];
}

const chained = (operand: string, operator: string, count = MOST_OPERANDS): string => `=${Array.from({ length: count }, () => operand).join(operator)}`;

describe("a chain of thousands of operators", () => {
  it("answers each arithmetic chain's value", AT_ONCE, () => {
    assert.equal(answerOf(chained("1", "^")), 1);
    assert.equal(answerOf(chained("1", "+")), MOST_OPERANDS);
    assert.equal(answerOf(chained("1", "-")), 2 - MOST_OPERANDS);
    assert.equal(answerOf(chained("1", "*")), 1);
    assert.equal(answerOf(chained("1", "/")), 1);
    assert.equal(answerOf(chained("A2", "+"), [[2]]), 2 * MOST_OPERANDS);
    assert.equal(answerOf(chained("1", "+", LONGEST_SUM)), LONGEST_SUM);
  });
  it("answers a run of thousands of signs and a power chain joined to text", AT_ONCE, () => {
    assert.equal(answerOf(`=${"-".repeat(MOST_OPERANDS * 2 - 1)}1`), -1);
    assert.equal(answerOf(`=${"-".repeat(MOST_OPERANDS * 2)}1`), 1);
    assert.equal(answerOf(`=${"1^".repeat(MOST_OPERANDS / 2 - 1)}1&2`), "12");
  });
  it("answers a chain of joins as the joined text", AT_ONCE, () => {
    assert.equal(answerOf(chained("1", "&")), "1".repeat(MOST_OPERANDS));
    assert.equal(answerOf(chained('"ab"', "&")), "ab".repeat(MOST_OPERANDS));
    assert.equal(answerOf(chained("A2", "&"), [["x"]]), "x".repeat(MOST_OPERANDS));
  });
  it("keeps Excel's rules along the chain: the first error, a power read left to right, the text cap", AT_ONCE, () => {
    assert.equal(answerOf(`${chained("1", "+")}+1/0+(-1)^0.5`), "#DIV/0!");
    assert.equal(answerOf(chained("2", "^")), "#NUM!");
    assert.equal(answerOf(`=2^3^2${"^1".repeat(MOST_OPERANDS - 3)}`), 64);
    assert.equal(answerOf(chained('REPT("x",9)', "&")), "x".repeat(MAX_TEXT_LENGTH));
  });
});

describe("a number written with leading zeros", () => {
  // JavaScript read 01.5 as a syntax error (#ERROR!); arithmeticOutcome reads it as 1.5, as Excel does.
  it("reads it as its value in arithmetic, comparisons and joins", AT_ONCE, () => {
    assert.equal(answerOf("=01.5+1"), 2.5);
    assert.equal(answerOf("=01E2+1"), 101);
    assert.equal(answerOf("=01.5^2"), 2.25);
    assert.equal(answerOf("=01.5=1.5"), true);
    assert.equal(answerOf("=01.5&2"), "1.52");
    assert.equal(answerOf("=00.1/0"), "#DIV/0!");
    assert.equal(answerOf("=01.5&1/0"), "#DIV/0!");
  });
});

describe("arithmeticOutcome over power calls opened one inside the next", () => {
  const nested = (base: string, exponents: string[]): string =>
    `${POWER_CALL}(`.repeat(exponents.length) + base + exponents.map((exponent) => `)(${exponent})`).join("");
  it("reads them left to right, each base's rest of bracket included", () => {
    assert.equal(arithmeticOutcome(nested("2", ["3", "2"])), 64);
    assert.equal(arithmeticOutcome(`${POWER_CALL}(${POWER_CALL}(2)(3)*2+1)(2)`), 289);
    assert.equal(arithmeticOutcome(`${POWER_CALL}( ${POWER_CALL} (2)(3) -1)(2)`), 49);
    assert.equal(arithmeticOutcome(nested("-2", ["2", "3"])), 64);
    assert.equal(
      arithmeticOutcome(
        nested(
          "1",
          Array.from({ length: MOST_OPERANDS * 2 }, () => "1"),
        ),
      ),
      1,
    );
  });
  it("answers the base's error before the exponent's, and the first error met", () => {
    assert.equal(arithmeticOutcome(nested("1/0", ["1E300*1E300", "2"])), DIV_ZERO_ERROR);
    assert.equal(arithmeticOutcome(nested("2", ["1/0", "1E300*1E300"])), DIV_ZERO_ERROR);
    assert.equal(arithmeticOutcome(nested("10", ["300", "2"])), NUM_ERROR);
  });
  it("reads nothing that is not closed as a power call", () => {
    assert.equal(arithmeticOutcome(`${POWER_CALL}(${POWER_CALL}(2)(3)`), null);
    assert.equal(arithmeticOutcome(`${POWER_CALL}(2)`), null);
    assert.equal(arithmeticOutcome(`${POWER_CALL} 2`), null);
    assert.equal(arithmeticOutcome(""), null);
  });
});

describe("joinedOperands, the operands of a top-level join each run on its own", () => {
  it("lists each operand passed through the join call, its arithmetic first", () => {
    assert.deepEqual(joinedOperands('"a"&1+2&B'), ['__text("a")', "__text((3))", "__text(B)"]);
  });
  it("is null where concatToSum does not join at the top level", () => {
    assert.equal(joinedOperands('"a"&1=1'), null);
    assert.equal(joinedOperands('&"a"'), null);
    assert.equal(joinedOperands('("a"&"b")'), null);
  });
  it("answers a join that does not parse as #ERROR! before an operand's own error", () => {
    assert.throws(
      () => evaluateConcat(`${POWER_CALL}((1&2))(1000)&"x"+`),
      (error: unknown) => isFormulaError(error) && error.display === "#ERROR!",
    );
  });
  it("cuts each join to the cap as it is made, so a pair the cut would split is dropped and the rest still joins", () => {
    const smile = "\u{1F600}";
    const almost = `"${"x".repeat(MAX_TEXT_LENGTH - 1)}"`;
    assert.equal(evaluateConcat(`${almost}&"${smile}"&"y"`), `${"x".repeat(MAX_TEXT_LENGTH - 1)}y`);
    assert.equal(evaluateConcat(`${almost}&"yz"`), `${"x".repeat(MAX_TEXT_LENGTH - 1)}y`);
  });
});
