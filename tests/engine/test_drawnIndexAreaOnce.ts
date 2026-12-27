// A cell formula reading one INDEX call through readers of a reference or its values, whose area is the one thing in it
// that draws, draws that area once and answers as the same formula with the area written as the value drawn: each
// reader reading the INDEX again in its own scope no longer draws again (#803). Any other formula is calculated as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { decidedLiteral, drawnIndexArea, withDrawnIndexAreaDecided } from "../../src/engine/drawnIndexArea.ts";
import { callsOneDrawUnskipped } from "../../src/engine/drawnAreaGrammar.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { randomCallsMade } from "../../src/engine/randomCalls.ts";

// A1:A4 hold 1 to 4.
const STORED_ROWS = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }]];

/** The rows from the formula's cell down with RAND answering `draws` in turn, and how many times RAND was called. */
function drawnAnswer(formula: string, draws: readonly number[], names: { name: string; refersTo: string }[] = []): { answer: CellValue[][]; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const taken: number[] = [];
  functionRegistry.register({ ...rand, handler: () => (taken.push(1), draws[(taken.length - 1) % draws.length] ?? 0) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]], names }]);
    return { answer: sheet?.data.slice(STORED_ROWS.length) ?? [], draws: taken.length };
  } finally {
    functionRegistry.register(rand);
  }
}

/** `value` as a literal written in a formula. */
const literalOf = (value: CellValue | undefined): string => (typeof value === "boolean" ? String(value).toUpperCase() : String(value));

/** What `template` answers with `{area}` written as the literal of what `area` alone answers for `draws`, in one draw. */
function decidedAnswer(template: string, area: string, draws: readonly number[]): { answer: CellValue[][]; draws: number } {
  const value = drawnAnswer(`=${area}`, draws).answer[0]?.[0];
  return { answer: drawnAnswer(template.replace("{area}", literalOf(value)), []).answer, draws: 1 };
}

/** Asserts that `template` with `{area}` written as `area` draws once and answers as `decidedAnswer` for each of `orders`. */
const assertDecidedOnce = (template: string, area: string, orders: readonly (readonly number[])[]): void =>
  orders.forEach((draws) => assert.deepEqual(drawnAnswer(template.replace("{area}", area), draws), decidedAnswer(template, area, draws), template + area));

const AREA_ONE_FIRST = [0.1, 0.9];
const AREA_TWO_FIRST = [0.9, 0.1];

const ISSUE_ROWS: readonly (readonly [string, string])[] = [
  ["=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*3)"],
  ["=ISREF(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*3)"],
  ["=SINGLE(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*3)"],
  ["=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*2)"],
  ["=ROW(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*2)"],
  ["=COLUMNS(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(RAND()*2)"],
  ['=CELL("address",A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))', "1+INT(RAND()*3)"],
  ["=SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,{area}))))", "1+INT(2*RAND())"],
  ["=TRIMRANGE(A1:INDEX((A1:A2,A3:A4),{1;2},1,{area}))", "1+INT(3*RAND())"],
  ["=SINGLE(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,{area})))", "1+INT(2*RAND())"],
  ["=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,{area})))", "1+INT(2*RAND())"],
];

describe("a cell reading one INDEX whose area is its one draw", () => {
  it("draws once and answers as the area written as drawn, on the issue's rows", () => {
    assert.deepEqual(drawnAnswer("=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))", AREA_ONE_FIRST), { answer: [["#VALUE!"]], draws: 1 });
    assert.deepEqual(drawnAnswer("=SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))))", AREA_ONE_FIRST), { answer: [[3]], draws: 1 });
    assert.deepEqual(drawnAnswer("=SINGLE(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))", AREA_ONE_FIRST), { answer: [[1]], draws: 1 });
    ISSUE_ROWS.forEach(([template, area]) => assertDecidedOnce(template, area, [AREA_ONE_FIRST, AREA_TWO_FIRST]));
  });

  it("does so over readers, references, positions and spellings of the area", () => {
    const indexes = ["(A1:A2,A3:A4)", "(A1:B2,A3:B4)", "A1:A4"].flatMap((reference) =>
      ["1,1", "{1;2},1", "0,1", "2,1", "1,{1,2}"].map((positions) => `INDEX(${reference},${positions},{area})`),
    );
    const areas = [
      "1+INT(3*RAND())",
      "IF(RAND()<0.5,1,2)",
      "ROUND(RAND(),0)+1",
      "1+INT(300%*RAND())",
      "CHOOSE(1+INT(2*RAND()),2,1)",
      "RAND()<0.5",
      "RAND()+1/0",
    ];
    const readers = [
      "{i}",
      "A1:{i}",
      "{i}:A4",
      "SUM(A1:{i})",
      "ROWS(A1:{i})",
      "SINGLE({i})",
      "SUM(TRIMRANGE({i}))",
      "SINGLE(SUM(TRIMRANGE(A1:{i})))",
      "COUNTA(TRIMRANGE({i},1,2))",
      "ISREF({i})",
    ];
    const templates = indexes.flatMap((index) => readers.map((reader) => `=${reader.replace("{i}", index)}`));
    templates.forEach((template) => areas.forEach((area) => assertDecidedOnce(template, area, [AREA_ONE_FIRST, AREA_TWO_FIRST, [0.6, 0.2]])));
  });

  it("answers the pins that read the area again as the area written as drawn", () => {
    const pins: readonly (readonly [string, readonly number[], CellValue, number])[] = [
      ["=SUM(A1:INDEX((A1:A2,A3:A4),2,1,IF(RAND()<0.5,1,2)))", AREA_TWO_FIRST, 10, 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)))", AREA_TWO_FIRST, 6, 1],
      ["=SUM(INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4)", AREA_ONE_FIRST, 10, 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),0,1,1+INT(2*RAND())))", AREA_TWO_FIRST, "#VALUE!", 1],
      ["=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(300%*RAND()))))", AREA_ONE_FIRST, 3, 1],
      ["=SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,+1+INT(3*RAND()))))", AREA_ONE_FIRST, 3, 1],
      ["=ROWS(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))))", AREA_ONE_FIRST, 1, 1],
      ["=ISREF(INDEX((A1:A2,A3:A4),1,1,RAND()+1/0))", AREA_ONE_FIRST, false, 1],
    ];
    pins.forEach(([formula, draws, answer, count]) => assert.deepEqual(drawnAnswer(formula, draws), { answer: [[answer]], draws: count }, formula));
  });
});

describe("a cell beside the permitted form", () => {
  it("reads its own formula as written under FORMULATEXT", () => {
    const formula = "=FORMULATEXT(INDEX((A5,A1),1,1,1+INT(2*RAND())))";
    assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: [[formula]], draws: 1 });
  });

  it("is calculated as before outside the permitted form, as on main", () => {
    const asOnMain: readonly (readonly [string, CellValue, number])[] = [
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,INT(1.9999999999999999)+0*RAND()))", 1, 1],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,1+INT(@RAND()*2)))", 1, 1],
      ["=INDEX(ZZZ1,1,1,1+INT(2*RAND()))", "#NAME?", 0],
      ["=SUM(A0:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))", "#NAME?", 1],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,0&1+INT(2*RAND())))", 1, 1],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,RAND()+@1))", 1, 1],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,RAND()+1:1))", 1, 1],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,IF(1,2,RAND())))", "#VALUE!", 0],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,RAND(}))", "#ERROR!", 0],
      ["=ROWS(INDEX((A1:A2,A3:A4),{1 2},1,1+INT(2*RAND())))", "#ERROR!", 0],
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,RAND()+))", "#ERROR!", 0],
    ];
    asOnMain.forEach(([formula, answer, count]) => assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: [[answer]], draws: count }, formula));
    const failedBeforeTheDraw: readonly (readonly [string, CellValue])[] = [
      ["=ROWS(INDEX((A1:A2,A3:A4),1,1,MOD(1/0,RAND())))", "#DIV/0!"],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,ROUND(1/0,RAND())))", "#DIV/0!"],
      ["=ISREF(INDEX((A1:A2,A3:A4),1,1,CHOOSE(0,1)+RAND()))", false],
      ["=SUM(A1:INDEX((A1:A2,A3:A4),1,1,RANDBETWEEN(1/0,2)))", "#DIV/0!"],
    ];
    failedBeforeTheDraw.forEach(([formula, answer]) => assert.deepEqual(drawnAnswer(formula, AREA_ONE_FIRST), { answer: [[answer]], draws: 0 }, formula));
    const zzz = [{ name: "ZZZ1", refersTo: "=IF(RAND()<0.5,A1,A3)" }];
    assert.deepEqual(drawnAnswer("=INDEX(ZZZ1,1,1,1+INT(2*RAND()))", AREA_ONE_FIRST, zzz), { answer: [["#REF!"]], draws: 2 });
  });
});

// Formulas outside the permitted form: another draw, reader, place, sheet, spacing, reference, position or area.
const NO_DRAWN_AREA = [
  "",
  "RAND()",
  "INDEX((A1:A2,A3:A4),1,1,2)",
  "INDEX((A1:A2,A3:A4),1,1)",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))+RAND()",
  "SUM(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),RAND())",
  "AVERAGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "SUM(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),1)",
  "TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())),A1)",
  "CELL(A5,INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "S!A1:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX((S!A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX (A1:A4,1,1,1+INT(2*RAND()))",
  "INDEX((A:A,B:B),1,1,1+INT(2*RAND()))",
  "INDEX(OFFSET(A1,0,0,2),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),A1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1+RAND(),1,1)",
  "INDEX((A1:A2,A3:A4),1,1,RAND()+RAND())",
  'INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,"1","2"))',
  "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,,2))",
  "INDEX((A1:A2,A3:A4),{1;2,3},1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),{},1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),{1-2},1,1+INT(2*RAND()))",
  "XFE1:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())):A0",
  "INDEX((A1:A2,ZZZ1:ZZZ2),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1,1,RAND(})",
  "INDEX((A1:A2,A3:A4),1,1,INDEX({1;2},1+INT(2*RAND())))",
  "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,TRUE,2))",
  "INDEX((A1:A2,A3:A4),1,1,x+INT(2*RAND()))",
  "A1:A2:INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())):A2:A4",
  "(INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND())))",
  "SUM(",
  "INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()",
];

describe("drawnIndexArea", () => {
  const area = (formula: string): string | null => {
    const span = drawnIndexArea(formula);
    return span === null ? null : formula.slice(span.start, span.end);
  };

  it("finds the area of an INDEX read through permitted readers", () => {
    assert.equal(area("INDEX((A1:A2,A3:A4),1,1,1+INT(2*RAND()))"), "1+INT(2*RAND())");
    assert.equal(area("SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1, IF(RAND()<0.5,1,2) ))))"), "IF(RAND()<0.5,1,2)");
    assert.equal(area("rows( $A$1:index(A1:A4,0,1,1+INT(2*RAND())) )"), "1+INT(2*RAND())");
    assert.equal(area("INDEX((A1:A2,A3:A4),1,1,RAND()<0.5):A4"), "RAND()<0.5");
    assert.equal(area('CELL("address",TRIMRANGE(A1:INDEX((A1:A2,A3:A4),{1;2},1,RANDBETWEEN(1,2)),2,1))'), "RANDBETWEEN(1,2)");
  });

  it("finds none in any other formula", () => {
    NO_DRAWN_AREA.forEach((formula) => assert.equal(drawnIndexArea(formula), null, formula));
  });

  it("writes the area as the literal of the value drawn, once, or leaves the formula", () => {
    const calls: string[] = [];
    const twoDraws = "ROWS(A1:INDEX(A1:A4,1+INT(2*RAND()),1,1+INT(2*RAND())))";
    assert.equal(
      withDrawnIndexAreaDecided(twoDraws, (text) => (calls.push(text), 2)),
      twoDraws,
    );
    assert.equal(
      withDrawnIndexAreaDecided("ROWS(A1:INDEX(A1:A4,1,1,1+INT(2*RAND())))", (text) => (calls.push(text), 2)),
      "ROWS(A1:INDEX(A1:A4,1,1,2))",
    );
    assert.deepEqual(calls, ["1+INT(2*RAND())"]);
    assert.equal(
      withDrawnIndexAreaDecided("INDEX(A1:A4,1,1,RAND())", () => "text"),
      "INDEX(A1:A4,1,1,RAND())",
    );
    assert.equal(
      withDrawnIndexAreaDecided("SUM(1)", () => assert.fail("no area to draw")),
      "SUM(1)",
    );
  });
});

describe("decidedLiteral", () => {
  it("writes a number, a logical and an error as the formula reads them", () => {
    assert.equal(decidedLiteral(2), "2");
    assert.equal(decidedLiteral(1.25), "1.25");
    assert.equal(decidedLiteral(-1), "(-1)");
    assert.equal(decidedLiteral(1e-9), "(1e-9)");
    assert.equal(decidedLiteral(1e21), "(1e+21)");
    assert.equal(decidedLiteral(true), "TRUE");
    assert.equal(decidedLiteral(false), "FALSE");
    assert.equal(decidedLiteral(spreadsheetError("#DIV/0!")), "#DIV/0!");
  });

  it("writes nothing for what no literal stands for", () => {
    [Number.NaN, Number.POSITIVE_INFINITY, "2", [[1]]].forEach((value) => assert.equal(decidedLiteral(value), null, String(value)));
  });
});

/** How far `formula`'s cell advanced its random stream, as RANDBETWEEN's calls saw it after each. */
function streamAdvance(formula: string): number {
  const randbetween = functionRegistry.get("RANDBETWEEN");
  assert.ok(randbetween);
  const seen = { advance: 0 };
  functionRegistry.register({
    ...randbetween,
    handler: (args, context) => {
      const answer = randbetween.handler(args, context);
      seen.advance = randomCallsMade(context.currentCell);
      return answer;
    },
  });
  try {
    new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...STORED_ROWS, [{ v: formula }]] }]);
    return seen.advance;
  } finally {
    functionRegistry.register(randbetween);
  }
}

describe("a RANDBETWEEN area", () => {
  it("advances the cell's random stream once, or not at all where its bounds fail", () => {
    assert.equal(streamAdvance("=SINGLE(TRIMRANGE(INDEX((A1:A2,A3:A4),1,1,RANDBETWEEN(1,2))))"), 1);
    assert.equal(streamAdvance("=SUM(A1:INDEX((A1:A2,A3:A4),1,1,RANDBETWEEN(1/0,2)))"), 0);
  });
});

describe("drawnIndexArea and callsOneDrawUnskipped on deep formulas", () => {
  it("answer without exhausting the stack", () => {
    const deep = 10000;
    const readers = `${"SUM(".repeat(deep)}INDEX(A1:A4,1,1,RAND())${")".repeat(deep)}`;
    assert.equal(readers.slice(drawnIndexArea(readers)?.start, drawnIndexArea(readers)?.end), "RAND()");
    assert.equal(callsOneDrawUnskipped(`${"ABS(".repeat(deep)}RAND()${")".repeat(deep)}`), false);
    assert.equal(drawnIndexArea(`INDEX(${"(".repeat(deep)}A1:A4${")".repeat(deep)},1,1,RAND())`), null);
    assert.equal(drawnIndexArea(`INDEX(${"(A1,".repeat(deep)}A2${")".repeat(deep)},1,1,RAND())`), null);
    assert.equal(drawnIndexArea(`INDEX(${"(".repeat(deep)}"))",A1${")".repeat(deep)},1,1,RAND())`), null);
    assert.equal(drawnIndexArea("INDEX((A1,'S'!A2),1,1,RAND())"), null);
  });
});

describe("callsOneDrawUnskipped", () => {
  it("admits a scalar expression that surely draws once", () => {
    [
      "RAND()",
      "1+INT(2*RAND())",
      " -RAND() * 3 ",
      "IF(RAND()<0.5,1,2)",
      "CHOOSE(1+INT(2*RAND()),2,1)",
      "ROUND(RANDBETWEEN(1,3)/2,0)",
      "MOD(INT(10*RAND()),3)+1",
      "1+INT(300%*RAND())",
      "TRUNC(RAND()*2)+1",
      "RAND()>=0.5",
    ].forEach((area) => assert.ok(callsOneDrawUnskipped(area), area));
  });

  it("refuses anything else", () => {
    const refused = [
      "",
      "2",
      "RAND()+RAND()",
      "IF(1,2,RAND())",
      "CHOOSE(1,RAND(),2)",
      "IF(A1,RAND(),2)",
      "0&RAND()",
      "RAND()+@1",
      "RAND()+1:1",
      "RAND()+x",
      "RAND()+名(1)",
      '"1"+RAND()',
      "RAND()+{1}",
      "RAND(}",
      "RAND()+",
      "(RAND()",
      "RAND())",
      "RAND(1)",
      "RANDBETWEEN(1)",
      "INT()",
      "IF(RAND())",
      "SUM(RAND())",
      "RAND()+#DIV/0!",
      "RAND ()",
      "RANDBETWEEN(RAND(),2)",
    ];
    refused.forEach((area) => assert.equal(callsOneDrawUnskipped(area), false, area));
  });
});
