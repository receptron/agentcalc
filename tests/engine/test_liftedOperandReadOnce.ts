// A one-cell call operand where a function takes one value (`ROMAN(499,RANDARRAY(1,1,0,4,TRUE))`) is calculated once
// per call, and so is MATCH's match type of any kind over an array of lookup values. Answers recorded on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { functionRegistry } from "../../src/engine/registry.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { matchCallOverArray } from "../../src/engine/arrayMatchType.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CalculationError, CellValue, FormulaValue } from "../../src/engine/types.ts";
import type { FunctionDefinition } from "../../src/engine/registry.ts";
import { shownChart } from "./formulaAnswers.ts";

interface Answer {
  cells: CellValue[][];
  errors: CalculationError[];
}

const answerOf = (formula: string): Answer => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }]);
  return { cells: (sheet?.data ?? []).map((row) => row.slice(0, 1)).filter(([cell]) => cell !== ""), errors: sheet?.errors ?? [] };
};

/** The calls each named function's handler receives while `run` runs, the handler replaced by `handlerOf` when given. */
function recordedCalls(names: readonly string[], run: () => void, handlerOf?: (definition: FunctionDefinition) => FunctionDefinition["handler"]): string[] {
  const calls: string[] = [];
  const definitions = names.map((name) => functionRegistry.get(name)).filter((definition) => definition !== undefined);
  definitions.forEach((definition) => {
    const handler = handlerOf?.(definition) ?? definition.handler;
    functionRegistry.register({
      ...definition,
      handler: (args, context) => {
        calls.push(definition.name);
        return handler(args, context);
      },
    });
  });
  try {
    run();
    return calls;
  } finally {
    definitions.forEach((definition) => functionRegistry.register(definition));
  }
}

const COUNTED = ["RANDARRAY", "SEQUENCE", "LET", "RAND", "SORT", "CONCAT", "TEXT"];

/** The cells `formula` answers, RANDARRAY answering `draws` in turn, and how many it answered. */
function drawnIn(formula: string, draws: readonly number[]): { cells: CellValue[][]; draws: number } {
  const queue = [...draws];
  const scripted = (): FormulaValue => [[queue.shift() ?? 0]];
  const holder: { answer?: Answer } = {};
  const calls = recordedCalls(
    ["RANDARRAY"],
    () => (holder.answer = answerOf(formula)),
    () => scripted,
  );
  return { cells: holder.answer?.cells ?? [], draws: calls.length };
}

const countedIn = (formula: string): { answer: Answer; calls: string[] } => {
  const holder: { answer?: Answer } = {};
  const calls = recordedCalls(COUNTED, () => (holder.answer = answerOf(formula)));
  assert.ok(holder.answer);
  return { answer: holder.answer, calls };
};

/** The charts a sheet shows with `formula` beside Database criteria whose computed cell draws [3,4]. */
const chartsBesideCriteria = (formula: string): unknown[] => {
  const data = [[{ v: "amount" }, { v: "test" }, { v: formula }], [{ v: "1" }, { v: '=SPARKLINE({3;4})=""' }], [{ v: "2" }]];
  return (new SpreadsheetEngine().calculate({ name: "S", data }).sparklines ?? []).map(({ chart }) => chart.values);
};

describe("a one-cell call operand of a function taking one value", () => {
  (
    [
      ["=ROMAN(499,SEQUENCE(1,1,2))", [["XDIX"]], ["SEQUENCE"]],
      ["=ABS(SEQUENCE(1,1,-2))", [[2]], ["SEQUENCE"]],
      ["=ROMAN(499,LET(x,3,x))", [["VDIV"]], ["LET"]],
      ['=ROMAN(499,SORT({"1"}))', [["LDVLIV"]], ["SORT"]],
      ["=MATCH(SEQUENCE(1,1,2),{1;3},1)", [[1]], ["SEQUENCE"]],
      ["=MATCH({2},{1;3},SEQUENCE(1,1,1))", [[1]], ["SEQUENCE"]],
      ['=IF(SEQUENCE(1,1,1),"y","n")', [["y"]], ["SEQUENCE"]],
      ['=CHOOSE(SEQUENCE(1,1,2),"a","b")', [["b"]], ["SEQUENCE"]],
      ["=ROWS(ABS(SEQUENCE(1,1,-2)))", [[1]], ["SEQUENCE"]],
      ["=ROMAN(499,LET(x,RAND(),INT(x*5)))", undefined, ["LET", "RAND"]],
    ] as const
  ).forEach(([formula, cells, calls]) => {
    it(`calculates the operand once in ${formula}`, () => {
      const counted = countedIn(formula);
      assert.deepEqual(counted.calls, calls);
      if (cells !== undefined) assert.deepEqual(counted.answer.cells, cells);
      assert.deepEqual(counted.answer.errors, []);
    });
  });

  it("answers from the one value it drew", () => {
    assert.deepEqual(drawnIn("=ROMAN(499,RANDARRAY(1,1,0,4,TRUE))", [0, 4]), { cells: [["CDXCIX"]], draws: 1 });
  });

  it("is read once by an Analysis ToolPak function, which still refuses a logical value", () => {
    ["=EDATE(45000,SEQUENCE(1))", "=WORKDAY(45000,SEQUENCE(1))", "=MROUND(5,SEQUENCE(1))"].forEach((formula) => {
      assert.deepEqual(countedIn(formula).calls, ["SEQUENCE"], formula);
    });
    assert.deepEqual(answerOf("=MROUND(5,LET(x,TRUE,x))").cells, [["#VALUE!"]]);
  });

  it("is read once where its value is an error, and the call reports the failure as before", () => {
    const { answer, calls } = countedIn("=ROUND(LET(z,1/0,z),0)");
    assert.deepEqual(answer.cells, [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(calls, ["LET"]);
    assert.deepEqual(
      answer.errors.map(({ error, type }) => [error, type]),
      [["Propagated error: #DIV/0!", "div_zero"]],
    );
    const caught = countedIn("=ISERROR(LET(z,1/0,z))");
    assert.equal(caught.answer.cells[0]?.[0], true);
    assert.deepEqual(caught.calls, ["LET"]);
  });

  it("answers as before where it lifts over several elements, or reads a blank cell", () => {
    assert.deepEqual(answerOf("=ABS(SEQUENCE(2,1,-1))").cells, [[1], [0]]);
    assert.deepEqual(answerOf("=ISBLANK(FILTER(D9,TRUE))").cells, [[false]]);
    assert.deepEqual(answerOf("=LEN(VSTACK(D9))").cells, [[1]]);
    assert.deepEqual(answerOf('=LEN(VSTACK("a""b"))').cells, [[3]]);
  });
});

describe("a one-cell call operand of a cell read again", () => {
  // The cell formula draws nothing, so it is read keeping the one-cell table (#979); that read answers an error, so the
  // cell is read again as before, each reading calculating the operand once.
  it("calculates the operand once per reading where the cell is read again after a lift answering an error", () => {
    (
      [
        ["=MATCH({2},{1;3},SEQUENCE(1,1,2))", [["#N/A"]]],
        ["=VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)", [["#N/A"]]],
      ] as const
    ).forEach(([formula, cells]) => {
      const counted = countedIn(formula);
      assert.deepEqual(counted.calls, ["SEQUENCE", "SEQUENCE"], formula);
      assert.deepEqual(counted.answer.cells, cells, formula);
      assert.deepEqual(counted.answer.errors, [], formula);
    });
  });
});

describe("a one-cell call operand whose value another reading may not take", () => {
  it("leaves an operand written again to the call, which draws each as on main, so neither stands for the other", () => {
    assert.deepEqual(drawnIn("=ATAN2(RANDARRAY(1,1),RANDARRAY(1,1))", [1, 2, 3, 4]), { cells: [[Math.atan2(4, 3)]], draws: 4 });
    const held = countedIn("=ATAN2(RANDARRAY(1,1)+1,RANDARRAY(1,1)+1)");
    assert.deepEqual(held.calls, ["RANDARRAY", "RANDARRAY"]);
    assert.deepEqual(held.answer.cells, countedIn("=LET(a,RANDARRAY(1,1),b,RANDARRAY(1,1),ATAN2(a+1,b+1))").answer.cells);
    [
      ["=ROUND(RANDARRAY(1,1,2,3,TRUE),RANDARRAY(1,1,2,3,TRUE)+1)", 2],
      ["=ROUND(RANDARRAY(1,1,2,3,TRUE)+1,RANDARRAY(1,1,2,3,TRUE))", 3],
    ].forEach(([formula, answer]) => {
      assert.deepEqual(drawnIn(String(formula), [2, 3, 2, 3]), { cells: [[answer]], draws: 4 }, String(formula));
    });
  });

  it("leaves an operand to the call where a callback's body comes to read like it once its names are written in", () => {
    const formula = "=MAKEARRAY(RANDARRAY(1,1,2,3,TRUE),1,LAMBDA(i,j,RANDARRAY(j,j,2,3,TRUE)))";
    assert.deepEqual(drawnIn(formula, [2, 2, 3, 2]), { cells: [[3], [2]], draws: 4 });
  });

  it("leaves an operand to a Database function, which reads a criteria formula written like it per record", () => {
    const draw = "RANDARRAY(1,1,0,1,TRUE)";
    const data = [["amount", "test", `=DSUM(A1:A3,${draw},B1:B2)`], [10, `=${draw}`], [20]].map((row) => row.map((v) => ({ v })));
    const queue = [1, 1, 1, 0, 1];
    const holder: { sum?: CellValue } = {};
    const calls = recordedCalls(
      ["RANDARRAY"],
      () => (holder.sum = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[2]),
      () => () => [[queue.shift() ?? 0]],
    );
    assert.deepEqual({ sum: holder.sum, draws: calls.length }, { sum: 20, draws: 5 });
  });

  it("leaves an operand to the call where a callback body written like it draws anew", () => {
    const formula = "=MAKEARRAY(RANDARRAY(1,1,2,3,TRUE),1,LAMBDA(i,j,RANDARRAY(1,1,2,3,TRUE)))";
    assert.deepEqual(drawnIn(formula, [2, 3, 2, 3, 2]), { cells: [[2], [3], [2]], draws: 5 });
  });
});

describe("a one-cell call operand the call reads at its own place", () => {
  it("decides as before what the value means there, and reports its failure", () => {
    (
      [
        ["=MATCH({2},{1;3},SEQUENCE(1,1,2))", [["#N/A"]], []],
        ["=IFERROR(MATCH({2},{1;3},SEQUENCE(1,1,2)),SEQUENCE(2))", [[1], [2]], []],
        ["=VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)", [["#N/A"]], []],
        ["=HLOOKUP(2,{1,3},SEQUENCE(1)/0,FALSE)", [["#N/A"]], []],
        ["=VLOOKUP(1,{1;3},SEQUENCE(1)/0,FALSE)", [["#DIV/0!"]], [["Propagated error: #DIV/0!", "div_zero"]]],
        ["=MATCH(2,{1;3},SEQUENCE(1)/0)", [["#DIV/0!"]], [["Propagated error: #DIV/0!", "div_zero"]]],
      ] as const
    ).forEach(([formula, cells, errors]) => {
      const { answer } = countedIn(formula);
      assert.deepEqual(answer.cells, cells, formula);
      assert.deepEqual(
        answer.errors.map(({ error, type }) => [error, type]),
        errors,
        formula,
      );
    });
  });
});

describe("MATCH's match type over an array of lookup values", () => {
  (
    [
      ['=MATCH({2},{1;3},CONCAT("1"))', [[1]], ["CONCAT"]],
      ['=MATCH({2;3},{1;3},TEXT(1,"0"))', [[1], [2]], ["TEXT"]],
      ["=MATCH({2},{1;3},LET(x,1,x>0))", [[1]], ["LET"]],
      ["=MATCH({2;3},{1;3},LET(x,1,x>0))", [[1], [2]], ["LET"]],
      ['=MATCH({2;3},{1;3},TEXT(RAND(),"0"))', undefined, ["TEXT", "RAND"]],
    ] as const
  ).forEach(([formula, cells, calls]) => {
    it(`calculates a text or logical match type once in ${formula}`, () => {
      const counted = countedIn(formula);
      assert.deepEqual(counted.calls, calls);
      if (cells !== undefined) assert.deepEqual(counted.answer.cells, cells);
    });
  });

  it("keeps a match type that is no number, text or logical value, or an error it may read through a reference, as written", () => {
    const call = (value: FormulaValue, matchType = "F1", writableAsValue = true): string | null =>
      matchCallOverArray({
        name: "MATCH",
        args: ["{2}", "{1;3}", matchType],
        liftsAt: (place) => place === 0,
        liftsBeyondHeldValuesAt: (place) => place === 0,
        evaluate: () => value,
        writableAsValue: () => writableAsValue,
        onKnownSheets: () => true,
        isPublicBuiltIn: () => true,
        withinElements: false,
      });
    assert.equal(call("1"), 'MATCH({2},{1;3},"1")');
    assert.equal(call(true), "MATCH({2},{1;3},(true))");
    assert.equal(call("1", '"1"'), null);
    assert.equal(call(true, "(true)"), null);
    assert.equal(call(DIV_ZERO_ERROR), null);
    assert.equal(call(DIV_ZERO_ERROR, "1/0"), "MATCH({2},{1;3},#DIV/0!)");
    assert.equal(call(DIV_ZERO_ERROR, "#DIV/0!"), null);
    assert.equal(call([[1]]), null);
    assert.equal(call(Number.NaN), null);
    assert.equal(call("1", "F1", false), null);
    assert.equal(call(2, "F1", false), "MATCH({2},{1;3},1)");
  });

  it("answers a text match type that is no number as before", () => {
    const { answer } = countedIn('=MATCH({2},{1;3},CONCAT("x"))');
    assert.deepEqual(answer.cells, [["#VALUE!"]]);
    assert.equal(answer.errors.length, 1);
  });
});

describe("a MATCH match type over an array left to the call", () => {
  it("reads a text or logical match type whose missing sheet IFERROR catches as its fallback, reporting nothing (#847)", () => {
    ['IFERROR(Missing!A1,"1")', "IFERROR(Missing!A1,TRUE)"].forEach((matchType) => {
      (
        [
          ["{2}", [[1]]],
          ["{2;3}", [[1], [2]]],
        ] as const
      ).forEach(([lookup, cells]) => {
        const { answer } = countedIn(`=MATCH(${lookup},{1;3},${matchType})`);
        assert.deepEqual(answer.cells, cells, matchType);
        assert.deepEqual(answer.errors, [], matchType);
      });
    });
  });

  it("leaves a match type drawing a chart to the call, which draws it last as on main", () => {
    ["SPARKLINE({3;4})", 'CONCAT(SPARKLINE({3;4}),"0")', 'CONCAT(BYROW({3,4},SPARKLINE),"0")'].forEach((matchType) => {
      assert.deepEqual(shownChart(`=IFERROR(MATCH({2},SPARKLINE({1;2}),${matchType}),"")`), [3, 4], matchType);
    });
  });
});

describe("an operand that may draw a chart, left to the call", () => {
  it("leaves an operand calling a chart or a Database function after a range sign to the call", () => {
    [
      "=LEFT(SPARKLINE({1;2}),LET(x,IFERROR(B1:SPARKLINE({3;4}),1),x))",
      '=IFERROR(MATCH({2},SPARKLINE({1;2}),IFERROR(B1:SPARKLINE({3;4}),"1")),"")',
      "=LEFT(SPARKLINE({1;2}),LET(x,IFERROR(D1:DSUM(A1:A3,1,B1:B2),1),x))",
      '=IFERROR(MATCH({2},SPARKLINE({1;2}),IFERROR(D1:DSUM(A1:A3,1,B1:B2),"1")),"")',
    ].forEach((formula) => assert.deepEqual(chartsBesideCriteria(formula), [[3, 4]], formula));
  });

  it("leaves an operand binding a Database function to another name to the call", () => {
    const aliased = "LET(SUM,DSUM,SUM(A1:A3,1,B1:B2))";
    [`=LEFT(SPARKLINE({1;2}),LET(x,${aliased},x))`, `=IFERROR(MATCH({2},SPARKLINE({1;2}),CONCAT(${aliased})),"")`].forEach((formula) =>
      assert.deepEqual(chartsBesideCriteria(formula), [[3, 4]], formula),
    );
  });

  it("keeps an operand whose longer name only contains the chart's", () => {
    ["=ROMAN(499,LET(sparklineRate,RAND(),INT(sparklineRate*5)))", '=MATCH({2;3},{1;3},TEXT(LET(sparklineRate,RAND(),sparklineRate),"0"))'].forEach((formula) =>
      assert.equal(countedIn(formula).calls.filter((name) => name === "RAND").length, 1, formula),
    );
  });

  it("leaves a match type whose Database criteria draw a chart to the call", () => {
    ["DSUM(A1:A3,1,B1:B2)>0", "CONCAT(DSUM(A1:A3,1,B1:B2))"].forEach((matchType) =>
      assert.deepEqual(chartsBesideCriteria(`=IFERROR(MATCH({2},SPARKLINE({1;2}),${matchType}),"")`), [[3, 4]], matchType),
    );
  });
});
