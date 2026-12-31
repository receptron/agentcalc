// A lifted call whose probe reads an operand that fails or answers an error, drawing nothing, reads it once: the call's
// own reading is handed the probe's failure or error, so a nest of such calls takes one reading per level.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/functions/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { operandKeeper, withComputedRanges, type KeptFailures } from "../../src/engine/computedRangeReads.ts";
import { evaluateCallOverArrays, type OperandRead } from "../../src/engine/arrayEvaluation.ts";
import type { ArrayOperand } from "../../src/engine/arrayExpression.ts";
import { callsBefore } from "../../src/engine/randomCalls.ts";
import { unknownError } from "../../src/engine/formulaError.ts";
import { DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { EvaluatorContext } from "../../src/engine/evaluatorContext.ts";
import type { FunctionDefinition } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { answer } from "./passedReferenceSheet.ts";
import { keepDecidingOperands } from "../../src/engine/decidingOperands.ts";
import {
  enterReadAheadArgument,
  keepSingleReadAhead,
  leaveReadAheadArgument,
  peekSingleReadAhead,
  readAheadKey,
  readsArgument,
} from "../../src/engine/readAheadValues.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";
import { liftDrawHolding } from "../../src/engine/liftDrawReading.ts";

/** How many times the handler of `name` runs while `formula` is calculated, and what the formula answers. */
function handlerRuns(name: string, formula: string): { answer: unknown; runs: number } {
  const definition = functionRegistry.get(name);
  assert.ok(definition, name);
  const runs = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((runs.count += 1), definition.handler(args, context)) });
  try {
    return { answer: answer(formula), runs: runs.count };
  } finally {
    functionRegistry.register(definition);
  }
}

const nested = (depth: number, name: string, inner: string): string => Array.from({ length: depth }).reduce<string>((text) => `${name}(${text})`, inner);

// Each #893 row: the wrapper nested, the innermost text over the held name `d`, the binding, and the binding written in place.
const ROWS: readonly (readonly [string, (name: string) => string, string])[] = [
  ["INT", (name) => `IF(ABS(${name}),A11,A1)&"!"`, "1"],
  ["INT", (name) => `IF(${name},A11,ABS(${name}))&"!"`, "1"],
  ["ABS", (name) => `IF(NOT(${name}),A1,A11)&"!"`, "TRUE"],
  ["INT", (name) => `${name}&"!"`, "1"],
  ["INT", (name) => `ABS(${name})&"!"`, "1"],
  ["INT", (name) => `(IF(${name},A11,A1)&"!")+${name}`, "1"],
];

const DEPTHS = [4, 8];

describe("a nest of lifted calls over an operand that fails", () => {
  it("runs each level's handler once, as the binding written in place does, and answers alike", () => {
    ROWS.forEach(([wrapper, innerOf, binding]) =>
      DEPTHS.forEach((depth) => {
        const held = handlerRuns(wrapper, `=LET(d,${binding},${nested(depth, wrapper, innerOf("d"))})`);
        const inPlace = handlerRuns(wrapper, `=${nested(depth, wrapper, innerOf(`(${binding})`))}`);
        assert.deepEqual(held, inPlace, `${wrapper} ${depth}`);
        assert.equal(held.runs, depth);
      }),
    );
  });

  it("runs each level's handler once over a name bound to an error, written or failed, and draws as in place (#920)", () => {
    const CORES = [(name: string) => `IF(ISNA(${name}),A11,A1)&"!"`, (name: string) => `IF(ISERROR(ABS(${name})),A11,A1)&"!"`];
    const ERRORS = ["NA()", "#N/A", "1/0", '"a"*1', "IF(RAND()<2,NA())"];
    CORES.forEach((innerOf) =>
      ERRORS.forEach((binding) =>
        DEPTHS.forEach((depth) => {
          const [held, inPlace] = [innerOf("d"), innerOf(`(${binding})`)];
          const [heldText, inPlaceText] = [`=LET(d,${binding},${nested(depth, "INT", held)})`, `=${nested(depth, "INT", inPlace)}`];
          assert.deepEqual(handlerRuns("INT", heldText), { answer: "#VALUE!", runs: depth }, heldText);
          assert.deepEqual(handlerRuns("INT", inPlaceText), { answer: "#VALUE!", runs: depth }, inPlaceText);
          assert.equal(handlerRuns("RAND", heldText).runs, handlerRuns("RAND", inPlaceText).runs, heldText);
        }),
      ),
    );
  });

  it("answers as before where a catcher or a table reading takes the failure", () => {
    [
      ['=LET(d,1,IFERROR(INT(INT(IF(ABS(d),A11,A1)&"!")),-1))', -1],
      ['=LET(d,1,ISERROR(INT(INT(IF(ABS(d),A11,A1)&"!"))))', true],
      ['=LET(d,1,SUM(INT(INT(IF(ABS(d),A11,A1)&"!"))))', "#VALUE!"],
      ["=LET(d,1,ERROR.TYPE(ABS(ABS(IF(d,1/0,A1:A2)))))", 2],
    ].forEach(([formula, expected]) => assert.deepEqual(answer(String(formula)), expected, String(formula)));
  });

  // Drawing nothing, the cell is read keeping the one-cell table, then again as before after that lift's error (#979).
  it("hands an operand read before another one failed its own reading, once per reading", () =>
    assert.deepEqual(handlerRuns("LET", '=ROUND(LET(x,1/0,x),INT(SEQUENCE(1)&"!"))'), { answer: "#DIV/0!", runs: 2 }));

  it("hands the failure to the call's early error checks too", () =>
    assert.deepEqual(handlerRuns("INT", '=EDATE(INT(LET(x,1,x)&"!"),)'), { answer: "#VALUE!", runs: 1 }));
});

// Each operand draws through a callback handed a draw by name, so a second reading may answer otherwise: as on main, it
// is read again, two draws taken, and the second reading answers.
const DRAWN_BY_CALLBACK = [
  ['=ABS(INT(LET(x,REDUCE(1,{100},RANDBETWEEN),IF(x<50,"!",7))))', 7],
  ["=ROUND(INDEX(A1:A2,IF(REDUCE(1,{100},RANDBETWEEN)<50,3,1)),0)", 1],
  ["=ABS(LET(x,REDUCE(1,{100},RANDBETWEEN),IF(x<50,#N/A,7)))", 7],
] as const;

// A function handed by name to a helper is called again where the operand is read again, as on main.
const CALLED_BY_NAME = ["=ABS(LET(x,REDUCE(1,{1},LHS),IF(x<2,#N/A,7)))", '=ABS(INT(LET(x,REDUCE(1,{1},LHS),IF(x<2,"!",7))))'];

// A workbook function that counts its calls, handed by name to a helper, its name bound again later in the same LET.
const HIDDEN_BY_LATER_BINDING = ["=ABS(LET(x,REDUCE(1,{1},MYADD),MYADD,0,IF(x<2,#N/A,7)))", '=ABS(INT(LET(x,REDUCE(1,{1},MYADD),MYADD,0,IF(x<2,"!",7))))'];

/** What `formula` answers in A1 and `=MYADD(1,1)` beside it in B1, MYADD a workbook function answering its call count. */
function besideCounter(formula: string): CellValue[] {
  const calls = { count: 0 };
  const counter: FunctionDefinition = {
    name: "MYADD",
    handler: () => (calls.count += 1),
    minArgs: 2,
    maxArgs: 2,
    description: "",
    examples: [],
    category: "Custom",
  };
  return functionRegistry.withOverlay(new Map([["MYADD", counter]]), () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }, { v: "=MYADD(1,1)" }]] }]);
    return [sheet?.data[0]?.[0] ?? null, sheet?.data[0]?.[1] ?? null];
  });
}

describe("an operand whose probe took a draw, or that hands a function by name", () => {
  it("is read again, failure or error alike, as on main", () => {
    DRAWN_BY_CALLBACK.forEach(([formula, expected]) => assert.deepEqual(handlerRuns("RANDBETWEEN", formula), { answer: expected, runs: 2 }, formula));
    CALLED_BY_NAME.forEach((formula) => assert.equal(handlerRuns("LHS", formula).runs, 2, formula));
  });

  it("is read again where a later binding in its LET takes the function's name, as on main", () =>
    HIDDEN_BY_LATER_BINDING.forEach((formula) => assert.deepEqual(besideCounter(formula), [7, 3], formula)));
});

const PROBED_CELL = { row: 0, col: 0 };
const FAILING_CALL = "F(x)";
const probedOperand: ArrayOperand = { kind: "call", start: "ABS(".length, end: "ABS(F(x)".length, text: FAILING_CALL };

/** What a lifted `ABS(F(x))` hands its keeper when reading `F(x)` answers `answerOf`, taking a draw where `draws`. */
function probedRead(draws: boolean, answerOf: () => FormulaValue): OperandRead | undefined {
  const handed: { read?: OperandRead } = {};
  const evaluate = (): FormulaValue => {
    if (draws) callsBefore(PROBED_CELL);
    return answerOf();
  };
  const probeContext: EvaluatorContext = { ...failingContext, currentCell: PROBED_CELL, evaluateKeepingBlanks: evaluate };
  try {
    evaluateCallOverArrays("ABS(F(x))", [probedOperand], probeContext, "answer", undefined, (_text, _value, _after, read) => (handed.read = read));
  } catch {
    // The probe's failure is thrown on after it is handed over.
  }
  return handed.read;
}

describe("the probe of a lifted call", () => {
  const failure = unknownError("fails");
  const fail = (): never => {
    throw failure;
  };

  it("tells the keeper whether reading the operand took a draw, answered or failed", () =>
    [true, false].forEach((draws) => {
      assert.deepEqual(
        probedRead(draws, () => VALUE_ERROR),
        { drew: draws, oneCell: { shaped: VALUE_ERROR, place: 0, handed: false } },
      );
      assert.deepEqual(probedRead(draws, fail), { drew: draws, failure });
    }));
});

const CATCHER = "IFERROR(SEQUENCE(1)+RANDARRAY(1),5)";
const catcherOperands: ArrayOperand[] = ["SEQUENCE(1)", "RANDARRAY(1)"].map((text) => {
  const start = CATCHER.indexOf(text);
  return { kind: "call", start, end: start + text.length, text };
});
const HELD_ANSWER = 7;
const CARRIED_VALUE = 42;
const fallbackKey = (call: string): string => readAheadKey("IFERROR", parseFunctionArgs(call.slice("IFERROR(".length, -1)), 1);

/** Whether the rewritten catcher `rewritten` is read in its own scope, with the value kept for the call as written now
 *  kept under its own key only. */
const carriedTo = (rewritten: string): boolean =>
  readsArgument(PROBED_CELL, rewritten) &&
  peekSingleReadAhead(PROBED_CELL, fallbackKey(rewritten))?.value === CARRIED_VALUE &&
  peekSingleReadAhead(PROBED_CELL, fallbackKey(CATCHER)) === undefined;

/** What the catcher's lift hands each operand's read, and its held answer, `SEQUENCE(1)` handed by a decision where `handed`. */
function liftedCatcher(handed: boolean): { reads: [string, OperandRead | undefined][]; held: FormulaValue | null } {
  const reads: [string, OperandRead | undefined][] = [];
  const holding = liftDrawHolding((text, _value, _after, read) => reads.push([text, read]));
  const evaluate = (text: string): FormulaValue => {
    if (text === "RANDARRAY(1)") callsBefore(PROBED_CELL);
    return handed && text === "SEQUENCE(1)" ? readAgain(text) : [[1]];
  };
  const context: EvaluatorContext = { ...failingContext, currentCell: PROBED_CELL, evaluateKeepingBlanks: evaluate };
  enterReadAheadArgument(PROBED_CELL, CATCHER);
  try {
    keepSingleReadAhead(PROBED_CELL, fallbackKey(CATCHER), CARRIED_VALUE, CATCHER);
    if (handed) keepDecidingOperands(PROBED_CELL, [{ place: catcherOperands[0]?.start ?? 0, text: "SEQUENCE(1)", value: [[1]] }], CATCHER);
    evaluateCallOverArrays(CATCHER, catcherOperands, context, "answer", undefined, holding.keep);
    const written = { name: "IFERROR", argsStr: "SEQUENCE(1)+RANDARRAY(1),5", call: CATCHER };
    return { reads, held: holding.answer(written, catcherOperands, context, () => (rewritten) => (carriedTo(rewritten) ? HELD_ANSWER : 0)) };
  } finally {
    leaveReadAheadArgument();
  }
}

describe("a catcher's lift over an operand a decision handed", () => {
  it("tells the keeper the operand was handed, and holds nothing", () => {
    const { reads, held } = liftedCatcher(true);
    assert.deepEqual(
      reads.map(([text, read]) => [text, read?.oneCell?.handed]),
      [
        ["SEQUENCE(1)", true],
        ["RANDARRAY(1)", false],
      ],
    );
    assert.equal(held, null);
  });

  it("holds the same lift's draw where nothing was handed, what was read ahead for it carried to the rewritten call", () =>
    assert.equal(liftedCatcher(false).held, HELD_ANSWER));
});

const ARGS = ["ABS(A2)", "A1"];

/** What `operandKeeper` keeps for the call `name` over `args` when the probe hands `text` its `value`, `failure` and
 *  whether it `drew`. */
function keptBy(name: string, args: readonly string[], text: string, value: FormulaValue, failure?: unknown, drew = false) {
  const values = new Map<string, FormulaValue>();
  const failures: KeptFailures = new Map();
  operandKeeper(name, args, values, failures)(text, value, false, { drew, failure });
  return { values: [...values], failures: [...failures] };
}

describe("the keeper of a failed probe", () => {
  const failure = unknownError("fails");

  it("keeps the failure of an operand that draws nothing, and no value for it", () =>
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(A2)", VALUE_ERROR, failure), { values: [], failures: [["ABS(A2)", failure]] }));

  it("keeps an error the probe answered without failing", () =>
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(A2)", VALUE_ERROR), { values: [["ABS(A2)", VALUE_ERROR]], failures: [] }));

  it("keeps a drawing operand's error as its value, as before", () =>
    assert.deepEqual(keptBy("ROUND", ["RAND()/0", "A1"], "RAND()/0", DIV_ZERO_ERROR, failure), { values: [["RAND()/0", DIV_ZERO_ERROR]], failures: [] }));

  it("keeps no failure or error where the probe took a draw, or the operand hands a function or a clock by name", () => {
    const none = { values: [], failures: [] };
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(A2)", VALUE_ERROR, failure, true), none);
    assert.deepEqual(keptBy("ROUND", ARGS, "ABS(A2)", VALUE_ERROR, undefined, true), none);
    const byName = "REDUCE(1,{1},MYADD)";
    assert.deepEqual(keptBy("ROUND", [byName, "A1"], byName, VALUE_ERROR, failure), none);
    const clockByName = "IF(MAP({1},NOW)>1,NA())";
    assert.deepEqual(keptBy("ROUND", [clockByName, "A1"], clockByName, VALUE_ERROR, failure), none);
  });

  it("keeps nothing where the operand is written twice, beside a callback, in a Database function, or naming a chart", () => {
    const none = { values: [], failures: [] };
    assert.deepEqual(keptBy("ROUND", ["ABS(A2)", "ABS(A2)+1"], "ABS(A2)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("ROUND", ["ABS(A2)", "LAMBDA(y,y)"], "ABS(A2)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("DSUM", ["ABS(A2)", "A1", "A2"], "ABS(A2)", VALUE_ERROR, failure), none);
    assert.deepEqual(keptBy("ROUND", ["SPARKLINE(x)", "A1"], "SPARKLINE(x)", VALUE_ERROR, failure), none);
  });
});

const readAgain = (text: string): never => {
  throw new Error(`read ${text} again`);
};

const failingContext: EvaluatorContext = {
  getCellValue: readAgain,
  getRangeValues: readAgain,
  getRangeGrid: readAgain,
  evaluateFormula: readAgain,
  evaluateValue: readAgain,
  evaluateKeepingBlanks: readAgain,
};

describe("a kept failure", () => {
  const failure = unknownError("fails");
  const readers = withComputedRanges(failingContext, new Map(), undefined, new Map([["ABS(A2)", failure]]));

  it("is thrown again by every reader of its operand, brackets around it included", () =>
    [readers.evaluateFormula, readers.evaluateValue, readers.evaluateKeepingBlanks, readers.getRangeGrid].forEach((read) =>
      assert.throws(
        () => read?.("(ABS(A2))"),
        (thrown) => thrown === failure,
      ),
    ));

  it("leaves any other text read anew", () => assert.throws(() => readers.evaluateFormula("ABS(y)"), /read ABS\(y\) again/));
});
