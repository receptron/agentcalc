// A one-value argument the evaluator read ahead at a range place without a draw stands for the call's own reading of it:
// XLOOKUP's and XMATCH's lookup array beside a lookup value written alike, and the argument ROWS and COLUMNS size. Each
// such formula answers, and calculates its chart, as the same formula with that argument bound by LET.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { undrawnReadAheadTableIn, type RangePlaceRead } from "../../src/engine/computedRangeReads.ts";
import { readsAgainAlike } from "../../src/engine/rereadValueText.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1:C4 hold n, v and a criterion over each row (C2 draws once per row read); A2:A4 hold 1, 2, 3 and B2:B4 10, 20, 30.
const ROWS_HELD = [
  ["n", "v", "c"],
  [1, 10, "=RAND()<0.7"],
  [2, 20, null],
  [3, 30, null],
];
const DRAWS = [0.5, 0.9, 0.1, 0.2, 0.3, 0.9, 0.9, 0.9, 0.9, 0.9, 0.1, 0.8, 0.2, 0.6];

interface Outcome {
  answer: CellValue;
  draws: number;
  calls: number;
}

/** What `formula` in D1 answers, its draws from `DRAWS`, and how many times `name` is called while it is calculated. */
function outcomeOf(formula: string, name = "SPARKLINE"): Outcome {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    const data = ROWS_HELD.map((row, at) => [...row, at === 0 ? formula : null].map((v) => ({ v })));
    const run = () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[3] ?? null;
    return { ...withScriptedDraws(DRAWS, run), calls: calls.length };
  } finally {
    functionRegistry.register(definition);
  }
}

const CHART = "LEN(SPARKLINE({1,2}))+1";
// One values that draw nothing: a chart in several shapes, and cell values the evaluator keeps (a blank cell's too).
const UNDRAWN = [CHART, "LEN(SPARKLINE({1,2}))*0+1", "N(SPARKLINE({1,2}))", `(${CHART})`, `-${CHART}`, `MAX(${CHART},0)`, "A2+0", "B9+0"];
const DRAWING_DSUM = "DSUM(A1:B4,2,C1:C2)";

/** The lookup call over `value` as both lookup value and lookup array, and the same with each bound by LET. */
const lookupPairs = (value: string): [string, string][] =>
  ["", ",0", ",-1", ",1", ",2", ",3"].flatMap((mode) => [
    [`=XMATCH(${value},${value}${mode})`, `=LET(e,${value},f,${value},XMATCH(e,f${mode}))`],
    [`=XLOOKUP(${value},${value},B2,99${mode})`, `=LET(e,${value},f,${value},XLOOKUP(e,f,B2,99${mode}))`],
  ]);

const SIZES = ["ROWS", "COLUMNS"];

/** ROWS and COLUMNS over value-answering forms of `value`, and the same with the whole argument bound by LET. */
const sizePairs = (value: string): [string, string][] =>
  SIZES.flatMap((size) =>
    [value, `XMATCH(1,${value})`, `${value}*2`, `SUM(${value})`].map((arg): [string, string] => [`=${size}(${arg})`, `=LET(x,${arg},${size}(x))`]),
  );

/** Asserts each formula answers, draws and calls SPARKLINE as its LET form does. */
const assertAsLet = (pairs: readonly [string, string][]): void =>
  pairs.forEach(([formula, bound]) => assert.deepEqual(outcomeOf(formula), outcomeOf(bound), formula));

describe("a one-value argument read ahead without a draw", () => {
  it("is calculated as often as written (the issue's rows)", () => {
    assert.deepEqual(outcomeOf(`=XMATCH(${CHART},${CHART})`), { answer: 1, draws: 1, calls: 2 });
    assert.deepEqual(outcomeOf("=ROWS(XMATCH(1,LEN(SPARKLINE({1,2}))*0+1))"), { answer: 1, draws: 1, calls: 1 });
    assert.deepEqual(outcomeOf(`=ROWS(LEN(SPARKLINE({1,2})))`), { answer: 1, draws: 1, calls: 1 });
  });

  it("is searched beside a lookup value written alike as its LET form searches it, in every match mode", () => {
    UNDRAWN.forEach((value) => assertAsLet(lookupPairs(value)));
  });

  it("is sized by ROWS and COLUMNS as its LET form is, beside a draw outside the call too", () => {
    UNDRAWN.forEach((value) => assertAsLet(sizePairs(value)));
    assertAsLet([[`=ROWS(${CHART})&"|"&RAND()`, `=LET(x,${CHART},ROWS(x))&"|"&RAND()`]]);
  });
});

describe("an argument whose reading drew, or may have", () => {
  it("is read again for a Database call, whose criteria cells may draw uncounted, a reference-answering call or a cell read, as on main", () => {
    assert.deepEqual(outcomeOf("=XMATCH(DSUM(A1:B4,2,A1:A2),DSUM(A1:B4,2,A1:A2))", "DSUM"), { answer: 1, draws: 1, calls: 3 });
    assert.deepEqual(outcomeOf(`=ROWS(XLOOKUP(1,${CHART},{5}))`), { answer: 1, draws: 1, calls: 2 });
    assert.deepEqual(outcomeOf("=XMATCH(LEN(SPARKLINE(B2:B3)),LEN(SPARKLINE(B2:B3)))"), { answer: 1, draws: 1, calls: 3 });
    assert.deepEqual(outcomeOf("=ROWS(LEN(SPARKLINE(B2:B3)))"), { answer: 1, draws: 1, calls: 2 });
    assert.deepEqual(outcomeOf(`=XMATCH(${DRAWING_DSUM},${DRAWING_DSUM})`, "DSUM"), { answer: "#N/A", draws: 10, calls: 3 });
    assert.deepEqual(outcomeOf(`=XMATCH(${DRAWING_DSUM},${DRAWING_DSUM},1)`, "DSUM"), { answer: "#N/A", draws: 10, calls: 3 });
    assert.deepEqual(outcomeOf(`=ROWS(${DRAWING_DSUM})&"|"&RAND()`, "DSUM"), { answer: "1|0.9", draws: 8, calls: 2 });
  });

  it("is read again where a fold hands a draw on by name, as on main", () => {
    const fold = "REDUCE(1,{100},RANDBETWEEN)>50";
    assert.deepEqual(outcomeOf(`=XMATCH(${fold},${fold})`), { answer: 1, draws: 5, calls: 0 });
    assert.deepEqual(outcomeOf(`=RAND()&"|"&ROWS(${fold})`), { answer: "0.5|1", draws: 4, calls: 0 });
  });
});

/** What `formula` answers on a sheet beside a workbook function TICK answering one more each call, and its draws. */
function besideTick(formula: string): { answer: CellValue; draws: number } {
  const ticks = { count: 0 };
  const tick: FunctionDefinition = {
    name: "TICK",
    handler: () => (ticks.count += 1),
    minArgs: 0,
    maxArgs: 2,
    description: "",
    examples: [],
    category: "Custom",
  };
  const run = () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }])[0]?.data[0]?.[0] ?? null;
  return functionRegistry.withOverlay(new Map([["TICK", tick]]), () => withScriptedDraws(DRAWS, run));
}

const YEAR_SEEN_FIRST = 2026;
const YEAR_SEEN_LATER = 2027;

/** What `formula` answers while the year turns after the first time a date reads it. */
function acrossNewYear(formula: string): CellValue {
  const getFullYear = Date.prototype.getFullYear;
  const seen: number[] = [];
  Date.prototype.getFullYear = (): number => (seen.push(1) === 1 ? YEAR_SEEN_FIRST : YEAR_SEEN_LATER);
  try {
    return outcomeOf(formula).answer;
  } finally {
    Date.prototype.getFullYear = getFullYear;
  }
}

describe("an argument that may answer otherwise when read again", () => {
  it("is read again where it calls a workbook function, as on main", () => {
    const ticked = "SUM(REDUCE(1,{1},TICK))";
    assert.deepEqual(besideTick(`=XLOOKUP(${ticked},${ticked},{7},RAND(),1)`), { answer: 7, draws: 0 });
    assert.deepEqual(besideTick(`=XMATCH(${ticked},${ticked},1)`).answer, 1);
    assert.deepEqual(besideTick("=ROWS(SEQUENCE(REDUCE(1,{1},TICK)))").answer, 2);
  });

  it("is read again where it writes text, which may read as a date in the year a read sees, as on main", () => {
    const dated = 'DATEVALUE("5-Jul")+LEN(SPARKLINE({1,2}))';
    assert.equal(acrossNewYear(`=XMATCH(${dated},${dated},1)`), 1);
    assert.equal(acrossNewYear(`=ROWS(SEQUENCE(${dated}-DATE(2026,7,4)))`), 366);
  });
});

/** The series of the chart `formula`'s cell shows. */
function shownChart(formula: string): unknown {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }]);
  return sheet?.sparklines?.map((sparkline) => sparkline.chart.values);
}

describe("the chart a cell shows", () => {
  it("is the one its LET form shows, a later argument's chart drawn after the lookup array's reading", () => {
    const pairs = [
      [`=XLOOKUP(${CHART},${CHART},{""},99,LEN(SPARKLINE({3,4})))`, `=LET(e,${CHART},f,${CHART},XLOOKUP(e,f,{""},99,LEN(SPARKLINE({3,4}))))`],
      [`=IF(XMATCH(${CHART},${CHART},LEN(SPARKLINE({3,4}))),"",0)`, `=LET(e,${CHART},f,${CHART},IF(XMATCH(e,f,LEN(SPARKLINE({3,4}))),"",0))`],
    ];
    pairs.forEach(([formula = "", bound = ""]) => assert.deepEqual(shownChart(formula), shownChart(bound), formula));
    // Written alike only by an unused fallback, the lookup array is read again after the lookup value's chart, as on main.
    assert.deepEqual(shownChart('=XLOOKUP(LEN(SPARKLINE({3,4})),LEN(SPARKLINE({1,2})),{""},LEN(SPARKLINE({1,2})))'), [[1, 2]]);
    assert.deepEqual(shownChart(pairs[0]?.[0] ?? ""), [[3, 4]]);
  });

  it("is the chosen branch's under ROWS and COLUMNS, the choice's decider not read again after it, as in the LET form", () => {
    const [decider, chosen] = ["LEN(SPARKLINE({3,4}))", "SPARKLINE({1,2})"];
    const choices = [
      `IF(${decider}=0,${chosen},0)`,
      `CHOOSE(${decider}+1,${chosen},0)`,
      `IFS(${decider}=0,${chosen},TRUE,0)`,
      `SWITCH(${decider},0,${chosen},0)`,
      `IFERROR(${decider}/0,${chosen})`,
      `IFNA(NA()+${decider},${chosen})`,
    ];
    SIZES.forEach((size) =>
      choices.forEach((choice) => {
        const formula = `=IF(${size}(${choice}),"",0)`;
        assert.deepEqual(shownChart(formula), [[1, 2]], formula);
        assert.deepEqual(shownChart(`=LET(x,${choice},IF(${size}(x),"",0))`), [[1, 2]], formula);
      }),
    );
  });
});

describe("ROWS and COLUMNS over an argument that may answer a reference or a table", () => {
  it("size it as before", () => {
    const sized = ["IF(TRUE,A2:A4)", "INDEX(A2:A4,1)", "A2:A4", "SEQUENCE(2)", "XLOOKUP(1,A2:A4,B2:C4)", "TRIMRANGE(A1:A9)", "A:A"];
    const answers = sized.flatMap((arg) => [outcomeOf(`=ROWS(${arg})`).answer, outcomeOf(`=COLUMNS(${arg})`).answer]);
    assert.deepEqual(answers, [3, 1, 1, 1, 3, 1, 2, 1, 1, 2, 4, 1, 1048576, 1]);
    assert.deepEqual([outcomeOf("=ROWS(SEQUENCE(2)+0)").answer, outcomeOf("=COLUMNS({1,2}*1)").answer], [2, 2]);
  });
});

describe("the declined pick of an aggregate (left as on main)", () => {
  it("still calculates the lookup array once for each reading", () => {
    assert.deepEqual(outcomeOf(`=SUM(XLOOKUP(2,${CHART},B2))`), { answer: "#N/A", draws: 1, calls: 3 });
  });
});

/** The readings noted for `text`, each with whether it drew. */
const noted = (text: string, readings: readonly (readonly [FormulaValue, boolean])[]): Map<string, RangePlaceRead[]> =>
  new Map([[text, readings.map(([value, drew]) => ({ value, drew }))]]);

// A lookup's value and array written alike.
const ARGS = ["SPARKLINE({1})", "SPARKLINE({1})"];

describe("undrawnReadAheadTableIn", () => {
  it("answers a value read once without a draw, its text bracketed or not", () => {
    assert.deepEqual(undrawnReadAheadTableIn(noted("SPARKLINE({1})", [[5, false]]), ["2", "(SPARKLINE({1}))"])("(SPARKLINE({1}))"), [[5]]);
    assert.deepEqual(undrawnReadAheadTableIn(noted("SUM(1)", [[[[1, 2]], false]]), ARGS)("SUM(1)"), [[1, 2]]);
  });

  it("answers nothing for a reading that drew, a text read twice or not read", () => {
    assert.equal(undrawnReadAheadTableIn(noted("SPARKLINE({1})", [[5, true]]), ARGS)("SPARKLINE({1})"), undefined);
    assert.equal(
      undrawnReadAheadTableIn(
        noted("SPARKLINE({1})", [
          [5, false],
          [5, false],
        ]),
        ARGS,
      )("SPARKLINE({1})"),
      undefined,
    );
    assert.equal(undrawnReadAheadTableIn(new Map(), ARGS)("SPARKLINE({1})"), undefined);
  });

  it("answers nothing where an argument other than the first writes the text alike too", () => {
    const read = noted("SPARKLINE({1})", [[5, false]]);
    assert.equal(undrawnReadAheadTableIn(read, ["2", "SPARKLINE({1})", "1", "(SPARKLINE({1}))"])("SPARKLINE({1})"), undefined);
    assert.deepEqual(undrawnReadAheadTableIn(read, ["(SPARKLINE({1}))", "SPARKLINE({1})", "1"])("SPARKLINE({1})"), [[5]]);
  });

  it("answers nothing for a text that may answer otherwise when read again", () => {
    ["DSUM(A1:B4,2,C1:C2)", "A1+0", "TICK(1)", 'LEN("5-Jul")', "5&-7"].forEach((text) =>
      assert.equal(undrawnReadAheadTableIn(noted(text, [[5, false]]), [text])(text), undefined, text),
    );
  });
});

const isPermitted = (name: string): boolean => ["LEN", "SPARKLINE", "XMATCH", "SUM"].includes(name);

describe("readsAgainAlike", () => {
  it("permits numbers, number arrays, operators, logical words and permitted calls", () => {
    ["LEN(SPARKLINE({1,2}))+1", "xmatch(1,len(sparkline({1;2}))*0+1)", "SUM(1,TRUE)^2%", "-(1.5E3>=2)"].forEach((text) =>
      assert.equal(readsAgainAlike(text, isPermitted), true, text),
    );
  });

  it("refuses text, joins, references, ranges, sheets, names, callbacks and other calls", () => {
    ['LEN("a")', "1&2", "A1+0", "SUM(A1:A2)", "SUM(S!A1)", "x+1", "SUM(REDUCE(1,{1},TICK))", "DSUM(1,2,3)", "SUM(1)@", "1B2", "SUM(#N/A)"].forEach((text) =>
      assert.equal(readsAgainAlike(text, isPermitted), false, text),
    );
  });
});
