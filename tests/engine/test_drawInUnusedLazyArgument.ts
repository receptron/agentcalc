// A draw in a reference call the resolver resolves ahead, inside an argument read only when needed (XLOOKUP's
// if_not_found, FILTER's if_empty, ISOMITTED's) of a holder standing in the formula itself, is not taken when the holder
// is decided, drawing nothing, not to read that argument (#349); elsewhere it is taken as before. The generated check: a formula holding such a call in an
// argument not read, its draws inside the reference call's own arguments, where the call is resolved and none is left as
// text, answers as its spelling with each draw written as its value. A draw beside the call, or in a call the passes
// leave as text (an INDEX inside a range they do not resolve), is compared with main instead, because writing it as a
// value changes how the argument is read (the whole-spill tests).
// Rerun with LAZY_DRAW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, GRID, ROWS } from "./passedReferenceSheet.ts";
import { cellAt } from "./cellAccess.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { resolveReferenceCalls } from "../../src/engine/referenceCalls.ts";
import { FormulaError } from "../../src/engine/formulaError.ts";
import { nextStream, withDrawsGivenBack } from "../../src/engine/functions/random.ts";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { calculateWith, loadCustomFunctions } from "../../src/engine/customFunctions.ts";

const DRAWS = 4;
const SEPARATOR = "|";
const TRIALS = 150;
// Past the length a regular expression built from a run of it could hold.
const LONG_STRING_LENGTH = 40_000;
const SEED = Number(process.env["LAZY_DRAW_SEED"] ?? Date.now() % 1_000_000);

/** The first draws of a formula's calculation, in order. */
const draws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** The cells, rows by columns, of the spill `formula` answers below the grid. */
function spillOf(formula: string, [rows, columns]: readonly [number, number]): CellValue[][] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...GRID, [{ v: formula }, {}], [{}, {}]] }]);
  assert.ok(sheet, "the sheet is calculated");
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => cellAt(sheet.data, ROWS + row, column)));
}

/** For each formula, how many draws its calculation takes before a RAND() written after it. */
function expectDrawsBefore(cases: readonly (readonly [string, number])[]): void {
  const sequence = draws();
  cases.forEach(([formula, count]) => {
    const next = Number(
      String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
        .split(SEPARATOR)
        .at(-1),
    );
    assert.equal(sequence.indexOf(next), count, formula);
  });
}

describe("a draw in an argument read only when needed", () => {
  it("is not taken when the argument is not read", () => {
    expectDrawsBefore([
      ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
      ["XLOOKUP(1,{1,2},{1,2},A1:OFFSET(A1,RAND(),0))", 0],
      ["XLOOKUP(11,A1:A2,A1:A2,A1:INDEX(A1:A3,RAND()*2+1))", 0],
      ['XLOOKUP(1,A1:A2,A1:A2,INDIRECT("A"&RANDBETWEEN(1,3)))', 0],
      ["XLOOKUP(1,A1:A2,A1:A2,TRIMRANGE(OFFSET(A1,RAND(),0,3)))", 0],
      ["XLOOKUP(1,A1:A2,A1:A2,XLOOKUP(99,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 0],
      ["(1+XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 0],
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))", 0],
      ["FILTER({1;2},{TRUE;FALSE},OFFSET(A1,RAND(),0))", 0],
      ["ISOMITTED(OFFSET(A1,RAND(),0))", 0],
      ["ISOMITTED(A1:INDEX(A1:A3,RAND()*2+1))", 0],
    ]);
  });

  it("is taken once when the argument is read", () => {
    expectDrawsBefore([
      ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 1],
      ["FILTER(A1:A2,A1:A2>100,OFFSET(A1,RAND(),0))", 1],
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(99,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 1],
    ]);
  });

  it("is read ahead as before inside another call's argument, which may read its holder ahead or as a reference", () => {
    expectDrawsBefore([
      ["SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))", 1],
      ["ROWS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 1],
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(2,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 1],
    ]);
    [
      ["=COUNTBLANK(XLOOKUP(NA(),A1:A2,A1:A2,OFFSET(S!A1,INT(RAND()*0)+2,0)))", "#N/A"],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+2,0)))", 3],
      ["=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))", 64],
      ["=AREAS(XLOOKUP(1,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+1,0)))", 1],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });

  it("is read ahead as before when whether the argument is read cannot be told ahead", () => {
    const [first] = draws();
    const ahead = Math.trunc((first ?? 0) * 2) === 1 ? 11 : 1;
    assert.equal(answer("=XLOOKUP(INT(RAND()*0)+99,A1:A2,A1:A2,OFFSET(A1,INT(RAND()*2),0))"), ahead);
    assert.equal(answer("=FILTER(A1:A2,A1:A2>INT(RAND()*0)+100,OFFSET(A1,INT(RAND()*2),0))"), ahead);
    expectDrawsBefore([
      // MAP takes two draws, then the fallback one.
      ["FILTER(A1:A2,MAP({1;1},{1;1},RANDBETWEEN),OFFSET(A1,RAND(),0))", 3],
    ]);
  });
});

describe("deciding whether an argument read only when needed is read", () => {
  it("is read ahead as before when deciding would draw, as a seed left out does, and the decision takes no draw", () => {
    expectDrawsBefore([
      ["XLOOKUP(1+0*SUM(LHS(1,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))", 1],
      ["XLOOKUP(1+0*SUM(SAMPLE(A1:A2,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))", 1],
      ['XLOOKUP(1+0*SUM(RANDOM.DRAW("normal",{0,1},1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))', 1],
      ["XLOOKUP(1+0*SUM(LHS(1,1,7)),A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
      // Deciding at the draw the resolver has reached would hold a fallback the lookup, drawing later, reads.
      ["XLOOKUP(SUM(LHS(1,1)),{0.5},{100},OFFSET(A1,RAND()*2,0),1)", 2],
      ["XLOOKUP(1+0*SUM(LHS(1,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))&ROWS(OFFSET(A1,0,0,RAND()*0+1))", 2],
    ]);
    assert.equal(answer("=XLOOKUP(SUM(LHS(1,1)),{0.2},{100},OFFSET(A1,NOW()*0,0),1)"), answer("=XLOOKUP(SUM(LHS(1,1)),{0.2},{100},A1,1)"));
  });

  it("tells a found cell equal to the marker from the argument read", () => {
    expectDrawsBefore([
      ['XLOOKUP(1,{1},{"agentcalc:argument read when needed"},OFFSET(A1,RAND(),0))', 0],
      ['FILTER({"agentcalc:argument read when needed"},{TRUE},OFFSET(A1,RAND(),0))', 0],
      ['XLOOKUP(1,{1},{"agentcalc:argument read when needed, again"},OFFSET(A1,RAND(),0))', 0],
      ['XLOOKUP({1;99},{1},{"agentcalc:argument read when needed"},OFFSET(A1,RAND(),0))', 1],
      ['XLOOKUP({1;2},{1;2},{"agentcalc:argument read when needed";"agentcalc:argument read when needed, again"},OFFSET(A1,RAND(),0))', 0],
    ]);
  });

  it("is read ahead as before when a reference call drawing stands in the other arguments", () => {
    expectDrawsBefore([["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0),OFFSET(A1,RAND()*0,0)-1)", 2]]);
  });
});

describe("what other readers of the formula see", () => {
  it("leaves every cell of the spill as main has it: calls the passes leave as text, and draws beside the call", () => {
    const leftAsText = ["TRIMRANGE(A1:A2+RAND()*0)", "A1:INDEX({1;2},RAND()*0+1)", "ANCHORARRAY(RAND())", "TRIMRANGE(FOO())"];
    const beside = ["OFFSET(A1,RAND()*0,0)+RAND()*0", "OFFSET(A1,RAND()*0,0)+INDEX(A1:A2,RAND()*0+1)", "税OFFSET(A1,RAND()*0,0)"];
    // One resolution leaves the INDEX ending the range as written, its base resolved; a second would resolve it too.
    const resolvedOnce = ["A1:INDEX(OFFSET(A1,0,0,2),RAND()*0+1)", 'A1:INDEX(INDIRECT("A1:A2"),RAND()*0+1)', "A1:INDEX(OFFSET(S!A1,0,0,2),NOW()*0+1)"];
    const resolved = ["OFFSET(A1,RAND()*0,0)", "A1:OFFSET(A1,RAND()*0+1,0)", 'INDIRECT("A"&RANDBETWEEN(1,1))'];
    // A lookup down A1:A2 answers a row of A11:B12, one across A1:B1 a column.
    const spilled = (fallback: string, blank: boolean): void => {
      assert.deepEqual(spillOf(`=XLOOKUP(1,A1:A2,A11:B12,${fallback})=""`, [1, 2]), [[blank, blank]], fallback);
      assert.deepEqual(spillOf(`=XLOOKUP(1,A1:B1,A11:B12,${fallback})=""`, [2, 1]), [[blank], [blank]], fallback);
    };
    [...leftAsText, ...beside, ...resolvedOnce].forEach((fallback) => spilled(fallback, false));
    resolved.forEach((fallback) => spilled(fallback, true));
  });

  it("keeps the reference XLOOKUP finds for an operator reading it, as the formula spelled without the call does", () => {
    ["A11:B12", "A11:A12", "A1:B1"].forEach((found) => {
      const lookIn = found === "A1:B1" ? "A1:B1" : "A1:A2";
      [`&"!"`, `=""`, `=0`].forEach((operator) => {
        const drawn = `=XLOOKUP(1,${lookIn},${found},OFFSET(A1,RAND()*0,0))${operator}`;
        assert.deepEqual(answer(drawn), answer(`=XLOOKUP(1,${lookIn},${found},A1)${operator}`), drawn);
      });
    });
  });

  it("decides as the holder's own evaluation does: computed ranges and unary plus", () => {
    [
      ["=XLOOKUP(99,A1:A2,A1:OFFSET(A1,1,0),OFFSET(A1,RAND()*0+2,0))", 21],
      ["=XLOOKUP(99,A1:A2,A1:INDEX(A1:A2,2),INDEX(A1:A3,3+0*RAND()))", 21],
      ["=XLOOKUP(+A11,{0;1},A1:A2,OFFSET(A1,RAND()*0+1,0))", 11],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });
});

// A number spelled plainly, and with a draw or the clock that leaves its value as it is.
const DRAWN: readonly ((k: number) => string)[] = [(k) => `RAND()*0+${k}`, (k) => `RANDBETWEEN(${k},${k})`, (k) => `NOW()*0+${k}`, (k) => `INT(RAND()*0)+${k}`];

interface Spelling {
  readonly drawn: string;
  readonly plain: string;
}

function referenceCall(random: Random): Spelling {
  const k = pick(random, [0, 1, 2, 3]);
  const [drawn, base] = [pick(random, DRAWN)(k), pick(random, ["A1", "B2", "S!A1"])];
  const shape = pick(random, [
    (n: string) => `OFFSET(${base},${n},0)`,
    (n: string) => `OFFSET(A1,0,0,${n}+1)`,
    (n: string) => `INDIRECT("A"&${n}+1)`,
    (n: string) => `A1:INDEX(A1:A12,${n}+1)`,
    (n: string) => `A1:OFFSET(A1,${n},0)`,
    (n: string) => `(S!A1):OFFSET(A1,${n},0)`,
    (n: string) => `INDEX(A1:C12,${n}+1,1)`,
    (n: string) => `TRIMRANGE(OFFSET(A1,${n},0,3))`,
    (n: string) => `OFFSET(A1,${n},0):B2`,
  ]);
  return { drawn: shape(drawn), plain: shape(String(k)) };
}

function holding(random: Random, call: Spelling): Spelling {
  // Each holder reads no argument it holds the call in: a value found, a row kept, an error before the fallback.
  const [found, mode] = [pick(random, ["1", "11", "NA()", "1/0"]), pick(random, ["0", "-1", "1"])];
  const oneColumn = [
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner})`,
    (inner: string) => `XLOOKUP(${found},{1,11},{1,11},${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner},${mode})`,
    (inner: string) => `XLOOKUP(${found},A1:A3,A1:A2,${inner})`,
    (inner: string) => `FILTER(A1:A2,A1:A2>0,${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,FILTER(B1:B2,B1:B2>0,${inner}))`,
    (inner: string) => `ISOMITTED(${inner})`,
  ];
  // Blank cells found in two dimensions; a lone INDEX is not resolved ahead, so its text stays and, on main as here,
  // stops the found reference reaching an operator.
  const twoDimensions = [
    (inner: string) => `XLOOKUP(${found},A1:A2,A11:B12,${inner})`,
    (inner: string) => `XLOOKUP(${found === "11" ? "2" : found},A1:B1,A11:B12,${inner})`,
  ];
  const holder = pick(random, call.plain.startsWith("INDEX(") ? oneColumn : [...oneColumn, ...twoDimensions]);
  const operand = pick(random, [
    (body: string) => body,
    (body: string) => `(${body})`,
    (body: string) => `${body}&"|"`,
    (body: string) => `1+(${body})`,
    (body: string) => `${body}=""`,
  ]);
  const spelled = (inner: string): string => `=${operand(holder(inner))}`;
  return { drawn: spelled(call.drawn), plain: spelled(call.plain) };
}

describe("generated: a draw that leaves its value as it is", () => {
  it(`takes no draw and answers as the formula spelled without it when the argument holding it is not read (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const [first] = draws();
    Array.from({ length: TRIALS }, () => holding(random, referenceCall(random))).forEach(({ drawn, plain }) => {
      const value = answer(drawn);
      assert.deepEqual(value, answer(plain), `seed ${SEED}: ${drawn}`);
      // An error answered is the whole formula's, so no draw after it shows.
      if (isSpreadsheetError(value)) return;
      const next = String(answer(`=(${drawn.slice(1)})&"${SEPARATOR}"&RAND()`))
        .split(SEPARATOR)
        .at(-1);
      assert.equal(Number(next), first, `seed ${SEED}: ${drawn} takes a draw`);
    });
  });
});

/** How many times resolving `formula` evaluates its holder, the holder answering `holderAnswers` of the text asked. */
function holderEvaluations(formula: string, holderAnswers: (text: string) => string | number): number {
  return resolvedWith(formula, holderAnswers).count;
}

/** What resolving `formula` gives, and how many times it evaluates its holder, answering `holderAnswers`. */
function resolvedWith(formula: string, holderAnswers: (text: string) => string | number): { text: string; count: number } {
  const asked = { count: 0 };
  const evaluateFormula = (text: string): string | number => {
    if (!text.startsWith("XLOOKUP(")) return Number(text);
    asked.count += 1;
    return holderAnswers(text);
  };
  const text = resolveReferenceCalls(formula, { getCellValue: () => 0, getRangeValues: () => [], evaluateFormula });
  return { text, count: asked.count };
}
const fallback = (calls: number): string => Array.from({ length: calls }, () => "OFFSET(A1,RAND(),0)").join("+");
const markerOf = (text: string): string => /"(agentcalc:[^"]*)"/.exec(text)?.[1] ?? "";

describe("setting aside an argument read only when needed", () => {
  it("decides each holder once, however many calls its argument holds", () => {
    [1, 5, 20].forEach((calls) => {
      assert.equal(
        holderEvaluations(`XLOOKUP(1,A1:A2,A1:A2,${fallback(calls)})`, () => 1),
        1,
        `unread, ${calls} calls`,
      );
      assert.equal(holderEvaluations(`XLOOKUP(99,A1:A2,A1:A2,${fallback(calls)})`, markerOf), 2, `read, ${calls} calls`);
    });
  });

  it("does not evaluate a holder whose argument holds no call resolved ahead that may answer anew, or whose other arguments draw", () => {
    ["OFFSET(A1,1,0)", "INDEX(A1:C12,RAND()+1,1)", "SUM(A1:A2)+RAND()"].forEach((argument) =>
      assert.equal(
        holderEvaluations(`XLOOKUP(1,A1:A2,A1:A2,${argument})`, () => 1),
        0,
        argument,
      ),
    );
    assert.equal(
      holderEvaluations("XLOOKUP(RAND(),A1:A2,A1:A2,OFFSET(A1,RAND(),0))", () => 1),
      0,
    );
    assert.equal(
      holderEvaluations("XLOOKUP(MAP({1},{1},RANDBETWEEN),A1:A2,A1:A2,OFFSET(A1,RAND(),0))", () => 1),
      0,
    );
  });
});

describe("setting aside: failures, names and malformed text", () => {
  it("takes the draws of an argument as before when deciding fails", () => {
    const cell = { row: 3, col: 3 };
    const drawContext = { currentCell: cell, functionName: "RAND", getCellValue: () => 0, getRangeValues: () => [] };
    const evaluateFormula = (text: string): number => {
      if (text.startsWith("XLOOKUP(")) throw new FormulaError("invalid_ref", "#REF!");
      return text === "RAND()" ? nextStream({ ...drawContext, evaluateFormula })() : Number(text);
    };
    const context = { ...drawContext, evaluateFormula };
    resolveReferenceCalls("XLOOKUP(Sheet9!A1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", context);
    const fresh = { ...context, currentCell: { row: 3, col: 3 } };
    const [, second] = [nextStream(fresh)(), nextStream(fresh)()];
    assert.equal(nextStream(context)(), second);
  });

  it("does not evaluate a holder for a name only ending in a reference call's, nor for malformed text", () => {
    assert.equal(
      holderEvaluations("XLOOKUP(1,A1:A2,A1:A2,税OFFSET(A1,RAND(),0))", () => 1),
      0,
    );
    assert.equal(
      holderEvaluations("税XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", () => 1),
      0,
    );
    assert.equal(
      holderEvaluations("XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*0,0)+[a,-1)", () => 1),
      0,
    );
    assert.equal(
      holderEvaluations("XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*0,0)+[a,-1])", () => 1),
      0,
    );
  });
});

describe("setting aside: strings the formula already holds", () => {
  const NUL = "\u0000";
  const slot = `${NUL}0${NUL}`;

  it("leaves a string spelled as a placeholder as it is, before and inside a holder", () => {
    assert.equal(answer(`=XLOOKUP("${slot}",{"${slot}"},{123},OFFSET(A1,RAND()*0,0))`), 123);
    assert.equal(answer(`="${slot}"&ISOMITTED(OFFSET(A1,FOO(),0))`), `${slot}FALSE`);
    assert.equal(answer(`=XLOOKUP("${NUL}0.0",{"${NUL}0.0"},{123},OFFSET(A1,RAND()*0,0))&"${NUL}1.0"`), `123${NUL}1.0`);
  });

  it("leaves such strings as they are beside several holders, and fences past a longer run", () => {
    const several = `="${slot}"&XLOOKUP(9,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"${slot}"&ISOMITTED(OFFSET(A1,RAND(),0))&"${NUL}1${NUL}"`;
    assert.equal(answer(several), `${slot}1${slot}FALSE${NUL}1${NUL}`);
    const doubled = `${NUL}${NUL}1${NUL}${NUL}`;
    assert.equal(answer(`=XLOOKUP("${NUL}${slot}${NUL}",A1:A2,A1:A2,OFFSET(A1,RAND()*0,0))&ISOMITTED(OFFSET(A1,RAND(),0))&"${doubled}"`), `1FALSE${doubled}`);
  });
});

describe("setting aside: sheet names, long strings and crossed brackets", () => {
  const NUL = "\u0000";

  it("leaves a sheet name the passes write as it is, whatever string it spells", () => {
    [`"${NUL}0${NUL}"`, `"${NUL}0.0"`].forEach((name) =>
      ["RAND()*0", "FOO()"].forEach((inner) => {
        const [sheet] = new SpreadsheetEngine().calculateWorkbook([
          { name: "S", data: [[{ v: `'${name}'!A1` }, { v: `=INDIRECT(A1)&ISOMITTED(OFFSET(A1,${inner},0))` }]] },
          { name, data: [[{ v: 123 }]] },
        ]);
        assert.ok(sheet, "the sheet is calculated");
        assert.equal(cellAt(sheet.data, 0, 1), "123FALSE", `${JSON.stringify(name)} ${inner}`);
      }),
    );
  });

  it("answers a long string beside holders as the same string beside no reference call", () => {
    const long = `"${NUL.repeat(LONG_STRING_LENGTH)}"`;
    assert.equal(
      answer(`=${long}&ISOMITTED(OFFSET(A1,FOO(),0))&${long}&ISOMITTED(OFFSET(A1,RAND()*0,0))`),
      answer(`=${long}&ISOMITTED(A1)&${long}&ISOMITTED(A1)`),
    );
  });

  it("leaves a formula whose brackets cross to the passes as they stand", () => {
    const zero = { currentCell: { row: 0, col: 0 }, functionName: "", getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: () => 0 };
    assert.equal(resolveReferenceCalls("ISOMITTED(OFFSET(A1,RAND(),0)+}ISOMITTED(OFFSET(A1,RAND(),0)))", zero), "ISOMITTED(A1+}ISOMITTED(A1))");
    assert.equal(
      holderEvaluations("ISOMITTED(OFFSET(A1,RAND(),0)+}ISOMITTED(OFFSET(A1,RAND(),0)))", () => 1),
      0,
    );
  });
});

describe("setting aside: what deciding ahead must not change", () => {
  const held = (column: string, inner: string): string => `XLOOKUP(1,{1},{""},OFFSET(A1,LEN(SPARKLINE(${column}1:${column}2))+${inner},0))`;

  /** The charts a formula below a two-by-two grid draws, and its value. */
  function chartsOf(formula: string, names: { name: string; refersTo: string }[] = []): { charts: unknown; value: CellValue } {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 1 }, { v: 2 }], [{ v: 3 }, { v: 4 }], [{ v: formula }]], names }]);
    assert.ok(sheet, "the sheet is calculated");
    return { charts: sheet.sparklines?.map(({ chart }) => chart.values), value: cellAt(sheet.data, 2, 0) };
  }

  it("lets an error the formula meets earlier win over one deciding would meet", () => {
    ["FOO()", "RAND()*0"].forEach((inner) => assert.equal(answer(`=A1:1+XLOOKUP(ABS(1,2),A1:A2,A1:A2,OFFSET(A1,${inner},0))`), "#VALUE!", inner));
  });

  it("draws the chart main draws when a held argument charts, written in it or through a defined name", () => {
    ["RAND()*0", "FOO()"].forEach((inner) => assert.deepEqual(chartsOf(`=${held("A", inner)}&${held("B", inner)}`), { charts: [[1, 3]], value: "" }, inner));
    const named = `=${held("A", "RAND()*0")}&XLOOKUP(1,{1},{""},OFFSET(A1,chartLength+RAND()*0,0))`;
    assert.deepEqual(chartsOf(named, [{ name: "chartLength", refersTo: "=LEN(SPARKLINE(B1:B2))" }]), { charts: [[1, 3]], value: "" });
  });
});

describe("setting aside: reads made ahead", () => {
  /** A3's value, the errors reported and the loops met, below 1 and 3 in A1:A2. */
  function belowOneAndThree(formula: string): { value: CellValue; errors: string[]; loops: number } {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 1 }], [{ v: 3 }], [{ v: formula }]] }]);
    assert.ok(sheet, "the sheet is calculated");
    return { value: cellAt(sheet.data, 2, 0), errors: sheet.errors.map(({ error }) => error), loops: sheet.circularLoops?.length ?? 0 };
  }

  it("does not read the formula's own cell while deciding, when the holder's own evaluation does not", () => {
    ["RAND()*0", "FOO()"].forEach((inner) =>
      assert.deepEqual(belowOneAndThree(`=XLOOKUP(1,A1:A2,A2:A3,OFFSET(A1,${inner},0))&"!"`), { value: "3!", errors: [], loops: 0 }, inner),
    );
    assert.deepEqual(belowOneAndThree("=A1:1+FILTER(A1:A2,A3,OFFSET(A1,RAND(),0))").loops, 0);
  });

  it("does not read the formula's own cell resolving an argument ahead, so a failure on its right reports first", () => {
    ["OFFSET(A1,A3,ABS(1,2)+RAND())", "OFFSET(A1,A3+RAND()*0,0)", "OFFSET(A1,ABS(1,2)+RAND(),0)"].forEach((call) => {
      const { errors, loops } = belowOneAndThree(`=ISOMITTED(${call})+OFFSET(A1,SQRT(1,2),0)`);
      assert.deepEqual({ sqrtReported: errors.some((error) => error.startsWith("SQRT")), loops }, { sqrtReported: true, loops: 0 }, call);
    });
  });

  it("draws the chart main draws when SPARKLINE is handed by name", () => {
    ["RAND()*0", "FOO()"].forEach((inner) => {
      const held = (column: string): string => `XLOOKUP(1,{1},{""},OFFSET(A1,SUM(MAP(${column}1:${column}2,SPARKLINE))+${inner},0))`;
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([
        { name: "S", data: [[{ v: 1 }, { v: 2 }], [{ v: 3 }, { v: 4 }], [{ v: `=${held("A")}&${held("B")}` }]] },
      ]);
      assert.deepEqual(
        sheet?.sparklines?.map(({ chart }) => chart.values),
        [[3]],
        inner,
      );
    });
  });
});

describe("setting aside: no calculation set off ahead", () => {
  /** The sheet `rows` (null for an empty cell) calculates to, with iteration settings when given. */
  function calculated(rows: (string | number | null)[][], iterativeCalculation?: { enabled: boolean; maxIterations: number }) {
    const data = rows.map((row) => row.map((v) => (v === null ? {} : { v })));
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, ...(iterativeCalculation ? { iterativeCalculation } : {}) }]);
    assert.ok(sheet, "the sheet is calculated");
    return {
      at: (row: number, col: number) => cellAt(sheet.data, row, col),
      loops: sheet.circularLoops ?? [],
      errors: sheet.errors.map(({ error }) => error),
      iterations: sheet.iteration?.iterations,
    };
  }

  it("spills a table whose lookup reads past the cell it picks as main does, with no loop", () => {
    ["RAND()*0", "FOO()"].forEach((inner) => {
      const sheet = calculated([
        [1, 2],
        [3, 4],
        [`=XLOOKUP(1,A1:A2,B2:B3,OFFSET(A1,${inner},0))&SEQUENCE(1,2)`, null],
      ]);
      assert.deepEqual([sheet.at(2, 0), sheet.at(2, 1), sheet.loops.length], ["41", "42", 0], inner);
    });
  });

  it("iterates as main does: one pass, the other cell's value unchanged", () => {
    const sheet = calculated(
      [
        [1, "=B1+0.0005"],
        [3, null],
        [`=XLOOKUP(1,A1:A2,A2:A3,OFFSET(A1,RAND()*0,0))&"!"`, null],
      ],
      { enabled: true, maxIterations: 5 },
    );
    assert.deepEqual([sheet.at(0, 1), sheet.at(2, 0), sheet.iterations], [0.0005, "3!", 1]);
  });

  it("finds only the loops main finds when another loop forces the traced calculation", () => {
    const own = calculated([["=ISOMITTED(OFFSET(A1,A1+RAND()*0,0))+OFFSET(A1,SQRT(1,2),0)", "=B1"]]);
    assert.deepEqual([own.loops, own.errors.some((error) => error.startsWith("SQRT"))], [[[{ sheet: "S", row: 0, col: 1 }]], true]);
    const unselected = calculated([
      [1, null, "=C1"],
      [3, null, null],
      [`=XLOOKUP(1,A1:A2,A2:A3,OFFSET(A1,RAND()*0,0))&"!"`, null, null],
    ]);
    assert.deepEqual([unselected.at(2, 0), unselected.loops], ["3!", [[{ sheet: "S", row: 0, col: 2 }]]]);
  });

  it("answers as main beside a table still to spill into what the holder reads", () => {
    const sheet = calculated([
      ["=XLOOKUP(1,{1;2},B1:B2,OFFSET(B1,RAND()*0,0))", "=SEQUENCE(2)"],
      [null, null],
      ["=SEQUENCE(2)", null],
    ]);
    assert.deepEqual([sheet.at(0, 0), sheet.at(0, 1), sheet.at(1, 1), sheet.at(2, 0), sheet.at(3, 0)], [1, 1, 2, 1, 2]);
  });
});

describe("setting aside: what is read and called ahead", () => {
  /** The values at `at`, and the loops met, of the sheet `rows` (null for an empty cell). */
  function sheetOf(rows: (string | number | null)[][]) {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: rows.map((row) => row.map((v) => (v === null ? {} : { v }))) }]);
    assert.ok(sheet, "the sheet is calculated");
    return { at: (row: number, col: number) => cellAt(sheet.data, row, col), loops: sheet.circularLoops ?? [], errors: sheet.errors.map(({ error }) => error) };
  }

  it("records no read of a formula still being calculated, deciding or resolving ahead", () => {
    const deciding = sheetOf([
      ["=B1", `=XLOOKUP(2,{1;2},A1:A2,OFFSET(A1,FOO(),0))&"!"`, "=C1"],
      [3, null, null],
    ]);
    assert.deepEqual([deciding.at(0, 0), deciding.at(0, 1), deciding.loops], ["3!", "3!", [[{ sheet: "S", row: 0, col: 2 }]]]);
    const resolving = sheetOf([
      ["=B1", "=ISOMITTED(OFFSET(A1,A1+RAND()*0,0))+OFFSET(A1,SQRT(1,2),0)", "=C1"],
      [3, null, null],
    ]);
    assert.deepEqual([resolving.loops, resolving.errors.some((error) => error.startsWith("SQRT"))], [[[{ sheet: "S", row: 0, col: 2 }]], true]);
  });

  it("calls a workbook's own function in the argument as main does: in turn, once", async () => {
    const tick = { name: "TICK", params: [], body: "globalThis.n=(globalThis.n||0)+1;return globalThis.n;" };
    const answers = async (rows: (string | number | null)[][]): Promise<CellValue[]> => {
      const sheet = { name: "S", data: rows.map((row) => row.map((v) => (v === null ? {} : { v }))), functions: [tick] };
      const set = await loadCustomFunctions([sheet]);
      try {
        const [calculated] = calculateWith(set, () => new SpreadsheetEngine().calculateWorkbook([sheet]));
        assert.ok(calculated, "the sheet is calculated");
        return [cellAt(calculated.data, 2, 1), cellAt(calculated.data, 4, 0)];
      } finally {
        set.dispose();
      }
    };
    const [held] = await answers([
      [1, null],
      [2, null],
      [3, "=ISOMITTED(OFFSET(A1,TICK(),0))&OFFSET(A1,TICK(),0)"],
      [4, null],
      [null, null],
    ]);
    assert.equal(held, "FALSE2");
    assert.deepEqual(
      await answers([
        [1, null],
        [2, null],
        [3, "=ISOMITTED(OFFSET(A1,TICK(),B4))&TICK()"],
        [4, "=0"],
        ["=TICK()", null],
      ]),
      ["FALSE2", 3],
    );
  });
});

describe("withDrawsGivenBack", () => {
  const cell = { row: 0, col: 0 };
  const context = { currentCell: cell, functionName: "RAND", getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: () => 0 };
  const draw = (): number => nextStream(context)();

  it("gives back the draws it took, after draws before it and with none before, and says it drew", () => {
    const fresh = { ...context, currentCell: { row: 1, col: 1 } };
    const { drew: freshDrew } = withDrawsGivenBack(fresh.currentCell, () => nextStream(fresh)());
    const afterFresh = nextStream(fresh)();
    assert.equal(freshDrew, true);
    assert.equal(afterFresh, nextStream({ ...fresh, currentCell: { row: 1, col: 1 } })());
    const first = draw();
    const { answer: probed, drew } = withDrawsGivenBack(cell, draw);
    assert.equal(drew, true);
    assert.notEqual(probed, first);
    assert.equal(draw(), probed);
  });

  it("says it drew nothing when it took no draw, and gives back on a throw", () => {
    const quiet = { row: 2, col: 2 };
    assert.equal(withDrawsGivenBack(quiet, () => 1).drew, false);
    const quietDraw = (): number => nextStream({ ...context, currentCell: quiet })();
    quietDraw();
    const taken: number[] = [];
    assert.throws(() => withDrawsGivenBack(quiet, () => assert.fail(String(taken.push(quietDraw())))));
    assert.equal(quietDraw(), taken[0]);
    assert.equal(withDrawsGivenBack(undefined, draw).drew, false);
  });
});
