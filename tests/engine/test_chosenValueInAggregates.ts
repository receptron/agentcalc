// An aggregate over a choosing call that one value decides reads what the call chooses as if it were
// written in its place (#453): `SUM(CHOOSE(2,B1:B3,TRUE))` counts the TRUE, as `SUM(TRUE)` does.
// The generated check: the aggregate over the call equals the aggregate over the chosen argument.
// Rerun with CHOSEN_VALUE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chosenReading, type ChosenReading } from "../../src/engine/chosenReading.ts";
import { placedArguments } from "../../src/engine/functions/chosenArgument.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { BLANK_ELEMENT, blankElementRead, isBlankElement } from "../../src/engine/blankElement.ts";

// A1:A3 hold 1, 0, 2; B1:B3 hold 10, the text "3", TRUE; C1:C3 are empty.
const ROWS: (string | number)[][] = [
  [1, 10, ""],
  [0, '="3"', ""],
  [2, "=TRUE", ""],
];
const answer = (formula: string) => valueBelow(ROWS, formula);

describe("a value chosen by one value", () => {
  it("is read as written in its place, the issue's formulas", () => {
    assert.equal(answer("=SUM(CHOOSE(2,B1:B3,TRUE))"), 1);
    assert.equal(answer("=SUM(SWITCH(2,1,B1:B3,2,TRUE))"), 1);
    assert.equal(answer('=SUM(CHOOSE(2,B1:B3,"3"))'), 3);
    assert.equal(answer("=SUM(IF(FALSE,B1:B3,TRUE))"), 1);
  });

  it("through IFS, IFERROR and IFNA", () => {
    assert.equal(answer("=SUM(IFS(FALSE,B1:B3,TRUE,TRUE))"), 1);
    assert.equal(answer("=SUM(IFERROR(TRUE,B1:B3))"), 1);
    assert.equal(answer("=SUM(IFNA(TRUE,B1:B3))"), 1);
    assert.equal(answer("=SUM(IFERROR(1/0,TRUE),A1:A3)"), 4);
    assert.equal(answer("=SUM(IFNA(NA(),TRUE),A1:A3)"), 4);
  });

  it("in the other aggregates", () => {
    assert.equal(answer("=COUNT(CHOOSE(2,B1:B3,TRUE),7)"), 2);
    assert.equal(answer("=AVERAGE(CHOOSE(1,TRUE,B1:B3),7)"), 4);
    assert.equal(answer('=MEDIAN(CHOOSE(2,B1:B3,"3"),7)'), 5);
    assert.equal(answer("=MIN(IF(TRUE,TRUE,B1:B3),7)"), 1);
    assert.equal(answer("=PRODUCT(SWITCH(1,1,TRUE,B1:B3),7)"), 7);
    assert.equal(answer("=AND(IF(FALSE,B1:B3,C1),TRUE)"), true);
  });

  it("is a branch left out as FALSE, one written empty as 0, and a failed choice as its error", () => {
    assert.equal(answer("=COUNT(IF(FALSE,B1:B3),7)"), 2);
    assert.equal(answer("=COUNT(IF(FALSE,B1:B3,),7)"), 2);
    assert.equal(answer("=SUM(IF(NA(),B1:B3,1))"), "#N/A");
    assert.equal(answer("=SUM(CHOOSE(5,B1:B3,1))"), "#VALUE!");
    assert.equal(answer("=SUM(IFNA(1/0,5),7)"), "#DIV/0!");
  });

  it("is a call its function refuses for its argument count, answering that refusal as the call does", () => {
    ["IFERROR(1/0)", "IF(TRUE)", "CHOOSE(1)", "IF(TRUE,1,2,3)", "IFS(TRUE,1,FALSE)"].forEach((call) =>
      assert.equal(answer(`=SUM(${call})`), answer(`=${call}`), call),
    );
  });

  it("keeps a chosen reference a reference: its text, logical values and blanks are skipped", () => {
    assert.equal(answer("=SUM(CHOOSE(2,A1:A3,B2))"), 0);
    assert.equal(answer("=COUNT(IF(TRUE,B3,A1:A3),7)"), 1);
    assert.equal(answer("=SUM(CHOOSE(2,A1:A3,B1:B3))"), 10);
  });
});

describe("a deciding argument that is a call", () => {
  it("decides by one value when the call answers one value, though it could answer a table", () => {
    assert.equal(answer("=SUM(IFERROR(IF(FALSE,B1:B3,TRUE),7))"), 1);
    assert.equal(answer("=SUM(IFNA(IF(FALSE,B1:B3,TRUE),7))"), 1);
    assert.equal(answer("=SUM(IF(CHOOSE(2,A1:A3,TRUE),TRUE,B1:B3))"), 1);
  });

  it("is never evaluated where the call would not reach it: a later IFS condition or SWITCH case", () => {
    // RAND draws from a sequence the engine restarts each calculation, so an extra draw shows.
    const firstDraw = answer("=SUM(RAND())");
    assert.equal(answer("=SUM(SWITCH(1,1,RAND(),IF(FALSE,B1:B3,RAND()),999))"), firstDraw);
    assert.equal(answer("=SUM(IFS(TRUE,RAND(),IF(FALSE,B1:B3,RAND()),999))"), firstDraw);
  });

  it("decides by an array when the call answers a table", () => {
    assert.equal(answer("=SUM(IFERROR(IF(TRUE,B1:B3,5),7))"), 10);
    assert.equal(answer("=SUM(IF(IF(TRUE,A1:A3,1)>0,5,1))"), 11);
  });
});

describe("a call an array decides", () => {
  it("is read as a table, element by element, as before", () => {
    assert.equal(answer("=SUM(IF(A1:A3>0,B1:B3,5))"), 15);
    assert.equal(answer("=COUNT(CHOOSE(A1:A3+1,TRUE,B1:B3,B1:B3))"), 1);
    assert.equal(answer('=SUM(IFERROR(1/A1:A3,"x"))'), 1.5);
  });
});

const VALUES: Record<string, CellValue> = {
  TRUE: true,
  FALSE: false,
  "1": 1,
  "2": 2,
  "5": 5,
  "NA()": NA_ERROR,
  BLANK: BLANK_ELEMENT,
  "BLANKED()": BLANK_ELEMENT,
  B9: BLANK_ELEMENT,
};

describe("chosenReading", () => {
  const evaluated: string[] = [];
  const evaluate = (text: string): CellValue => {
    evaluated.push(text);
    if (text === "1/0") throw new Error("Division by zero");
    return VALUES[text] ?? text;
  };
  const read = (text: string): ChosenReading | null =>
    chosenReading(text, {
      placed: (args) => ({
        read: (at) => blankElementRead(evaluate(args[at] ?? ""), "number"),
        answersTable: () => false,
        isBlankElement: (at) => isBlankElement(VALUES[args[at] ?? ""]),
      }),
      decidingKind: (_, call) => (call.includes(":") && call.startsWith("IF(A") ? "array" : "values"),
      mayAnswerTable: () => false,
      takesArgumentCount: (name, count) => count >= 2 && (name !== "IF" || count <= 3),
      surelyAnswersTable: () => false,
    });

  it("names the argument chosen, or the value answered", () => {
    assert.deepEqual(read("CHOOSE(2,B1:B3,TRUE)"), { kind: "argument", text: "TRUE" });
    assert.deepEqual(read("IF(FALSE,B1:B3, C1 )"), { kind: "argument", text: "C1" });
    assert.deepEqual(read("IF(FALSE,B1:B3,)"), { kind: "value", value: 0 });
    assert.deepEqual(read("IFERROR(1/0,B1:B3)"), { kind: "argument", text: "B1:B3" });
    assert.deepEqual(read("IFERROR(1,B1:B3)"), { kind: "value", value: 1 });
  });

  it("answers a failed choice from the deciding values already read, never evaluating the call again", () => {
    evaluated.length = 0;
    assert.deepEqual(read("CHOOSE(5,B1:B3,1)"), { kind: "value", value: VALUE_ERROR });
    assert.deepEqual(read("IF(NA(),B1:B3,1)"), { kind: "value", value: NA_ERROR });
    assert.deepEqual(read("IF(FALSE,B1:B3)"), { kind: "value", value: false });
    assert.deepEqual(read("SWITCH(5,1,B1:B3)"), { kind: "value", value: NA_ERROR });
    assert.deepEqual(evaluated, ["5", "NA()", "FALSE", "5", "1"]);
  });

  it("is null for anything that is no choosing call one value decides", () => {
    assert.equal(read("SUM(B1:B3)"), null);
    assert.equal(read("CHOOSE(2,B1:B3,TRUE)+1"), null);
    assert.equal(read("LET(x,1,x)"), null);
    assert.equal(read("IF(A1:A3>0,1,2)"), null);
    assert.equal(read("IFS(TRUE,1,FALSE)"), null);
    assert.equal(read("IF(TRUE)"), null);
    assert.equal(read("IF(TRUE,1,2,3)"), null);
  });

  it("names IFERROR's or IFNA's first argument when it is a blank element, which is no error, noting it answered one", () => {
    assert.deepEqual(read("IFERROR(BLANKED(),1)"), { kind: "argument", text: "BLANKED()", answeredBlank: true });
    assert.deepEqual(read("IFNA( BLANKED() ,1)"), { kind: "argument", text: "BLANKED()", answeredBlank: true });
  });

  it("leaves the blank unnoted where a name or cell written may make it a reference", () => {
    assert.deepEqual(read("IFERROR(BLANK,1)"), { kind: "argument", text: "BLANK" });
    assert.deepEqual(read("IFNA(B9,1)"), { kind: "argument", text: "B9" });
    assert.deepEqual(read("IFERROR(NA(),BLANK)"), { kind: "argument", text: "BLANK" });
    assert.deepEqual(read("IFERROR(1,BLANK)"), { kind: "value", value: 1 });
    assert.deepEqual(read("IF(BLANK,1,2)"), { kind: "argument", text: "2" });
    assert.deepEqual(read("CHOOSE(BLANK,1,2)"), { kind: "value", value: VALUE_ERROR });
  });

  it("lets a failure thrown in IFNA's first argument through, as IFNA does", () => {
    assert.throws(() => read("IFNA(1/0,5)"), /Division by zero/);
  });
});

describe("placedArguments", () => {
  it("evaluates each place once, two written alike included, for its value and its table test", () => {
    const draws: string[] = [];
    const evaluate = (text: string) => {
      draws.push(text);
      return text === "T" ? [[1], [2]] : draws.length;
    };
    const placed = placedArguments(["N()", "N()", "T"], evaluate);
    assert.deepEqual([placed.answersTable(0), placed.read(0), placed.read(1), placed.read(0)], [false, 1, 2, 1]);
    assert.deepEqual([placed.answersTable(2), placed.read(2)], [true, VALUE_ERROR]);
    assert.deepEqual(draws, ["N()", "N()", "T"]);
  });

  it("reads a blank element as 0 and says it is one; a table holding one is not", () => {
    const answers: Record<string, FormulaValue> = { B: BLANK_ELEMENT, T: [[BLANK_ELEMENT]], Z: 0 };
    const placed = placedArguments(["B", "T", "Z"], (text) => answers[text] ?? 1);
    assert.deepEqual([placed.read(0), placed.isBlankElement(0)], [0, true]);
    assert.deepEqual([placed.isBlankElement(1), placed.isBlankElement(2)], [false, false]);
  });

  it("throws, on each read, what the one evaluation threw", () => {
    const counted: string[] = [];
    const placed = placedArguments(["1/0"], (text) => {
      counted.push(text);
      throw new Error("Division by zero");
    });
    assert.equal(placed.answersTable(0), false);
    assert.equal(placed.isBlankElement(0), false);
    assert.throws(() => placed.read(0), /Division by zero/);
    assert.deepEqual(counted, ["1/0"]);
  });
});

const baseSeed = Number(process.env["CHOSEN_VALUE_SEED"] ?? Date.now() % 1_000_000);
const AGGREGATES = ["SUM", "COUNT", "AVERAGE", "MAX", "MIN", "PRODUCT", "MEDIAN", "STDEV", "SUMSQ", "AVERAGEA", "MINA", "DEVSQ", "AND", "OR"];
const CHOICES = ["TRUE", "FALSE", '"3"', '"x"', "5", "-2", "A1", "B2", "B3", "C1", "A1:A3", "B1:B3", "1/0", "NA()"];

/** A choosing call deciding by a written value, and the argument it chooses. */
function choosingCall(random: () => number, chosen: string, other: string): string {
  const firstOrSecond = random() < 0.5;
  const [first, second] = firstOrSecond ? [chosen, other] : [other, chosen];
  return pick(random, [
    `IF(${firstOrSecond ? "TRUE" : "FALSE"},${first},${second})`,
    `CHOOSE(${firstOrSecond ? 1 : 2},${first},${second})`,
    `SWITCH(${firstOrSecond ? 1 : 2},1,${first},2,${second})`,
    `IFS(${firstOrSecond ? "TRUE" : "FALSE"},${first},TRUE,${second})`,
  ]);
}

describe(`an aggregate over a choosing call is the aggregate over what it chooses (seed ${baseSeed})`, () => {
  it("for generated calls", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const aggregate = pick(random, AGGREGATES);
      const chosen = pick(random, CHOICES);
      const call = choosingCall(random, chosen, pick(random, ["B1:B3", "A1:A3", "{1,2}"]));
      const over = (argument: string) => answer(`=${aggregate}(${argument},7)`);
      assert.deepEqual(over(call), over(chosen), `seed ${baseSeed}: ${aggregate} over ${call}`);
    });
  });
});
