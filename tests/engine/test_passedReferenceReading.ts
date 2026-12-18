// How a chain of passing calls is read (passedReference.ts): through one memo, a nest's evaluations growing by
// a fixed count per level, and IFERROR and IFNA read from their arguments as the engine evaluates them (#277).
// Rerun with PASSED_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { passedThrough, readingOnce, type PassingReader } from "../../src/engine/passedReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { answersTable } from "../../src/engine/registry.ts";
import { isCellArray } from "../../src/engine/cellArray.ts";
import { holdsNoError } from "../../src/engine/answersAgree.ts";
import { callParts } from "../../src/engine/unionCalls.ts";
import { NA_ERROR, VALUE_ERROR, isSpreadsheetError, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { A1_B2, GRID, ROWS, answer, expectAnswers } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const baseSeed = Number(process.env["PASSED_REFERENCE_SEED"] ?? Date.now() % 1_000_000);

const nestOf = (depth: number): string => (depth === 0 ? "B2" : `IFERROR(SUM(A1:${nestOf(depth - 1)})+NA(),B2)`);
const directNestOf = (depth: number, core = "B2", wrapper = "IFERROR", fallback = "0"): string =>
  depth === 0 ? core : `${wrapper}(${directNestOf(depth - 1, core, wrapper, fallback)},${fallback})`;
const INNER_RANGE = /^SUM\(A1:(.*)\)\+NA\(\)$/;
// A table, a table of one error (which evaluates to that error) and a value, as the engine answers them.
const NEST_CORES: Readonly<Record<string, FormulaValue>> = { "B2:C2": [[12, 13]], "SORT(E8)": NA_ERROR, B2: 12 };
const NEST_VALUES: Readonly<Record<string, FormulaValue>> = { ...NEST_CORES, "NA()": NA_ERROR };
const catchesStub = (name: string, value: FormulaValue): boolean => (name === "IFNA" ? value === NA_ERROR : !holdsNoError(value));

interface Counted {
  evaluations: number;
  byText: Map<string, number>;
}

/** A text evaluated as the engine would, each evaluation counted: the range inside resolved first, IFERROR
 *  and IFNA read as they are defined, a table first answered element by element. */
function countingReader(): { reader: PassingReader; counted: Counted } {
  const counted: Counted = { evaluations: 0, byText: new Map() };
  const evaluateText = (text: string): FormulaValue => {
    counted.evaluations += 1;
    counted.byText.set(text, (counted.byText.get(text) ?? 0) + 1);
    const inner = INNER_RANGE.exec(text)?.[1];
    if (inner !== undefined) passedThrough(inner, reader);
    const call = callParts(text);
    if (call?.name !== "IFERROR" && call?.name !== "IFNA") return inner === undefined ? (NEST_VALUES[text] ?? 0) : NA_ERROR;
    const first = evaluateText(call.args[0] ?? "");
    return !isCellArray(first) && catchesStub(call.name, first) ? evaluateText(call.args[1] ?? "") : first;
  };
  const reader: PassingReader = {
    evaluate: evaluateText,
    evaluateKeepingTables: evaluateText,
    mayBeFollowed: () => true,
    mayAnswerTable: (text) => text.includes("SORT("),
    takesLetArguments: () => true,
  };
  return { reader, counted };
}

describe("evaluations through a nest", () => {
  // Deep enough to need the nest resolved at every level, shallow enough to stay quick if it doubles.
  const ENGINE_NEST_DEPTH = 6;
  // The first argument and the argument passed, read once at each level.
  const EVALUATIONS_PER_LEVEL = 2;
  const DIRECT_DEPTHS = [4, 8, 16, 32];

  it("grows by a fixed count per level, not by doubling", () => {
    [1, 4, 8, 12, 16].forEach((depth) => {
      const { reader, counted } = countingReader();
      assert.equal(passedThrough(nestOf(depth), reader), "B2");
      assert.ok(counted.evaluations <= EVALUATIONS_PER_LEVEL * depth, `${counted.evaluations} evaluations at depth ${depth}`);
    });
  });

  // A fallback that is the error caught again leaves every level's first argument caught.
  it("grows by a fixed count per level for IFERRORs and IFNAs nested directly round a table, an error or a value", () => {
    Object.keys(NEST_CORES).forEach((core) =>
      ["IFERROR", "IFNA"].forEach((wrapper) =>
        DIRECT_DEPTHS.forEach((depth) => {
          const { reader, counted } = countingReader();
          const nest = directNestOf(depth, core, wrapper, "NA()");
          assert.equal(passedThrough(nest, reader), core === "B2" ? "B2" : null, nest);
          assert.ok(counted.evaluations <= EVALUATIONS_PER_LEVEL * depth, `${counted.evaluations} evaluations of ${nest}`);
        }),
      ),
    );
  });

  it("evaluates the value at the core of a direct nest once", () => {
    DIRECT_DEPTHS.forEach((depth) => {
      const { reader, counted } = countingReader();
      passedThrough(directNestOf(depth), reader);
      assert.equal(counted.byText.get("B2"), 1, `depth ${depth}`);
    });
  });

  it("answers a deep nest in the engine", () => {
    assert.equal(answer(`=SUM(A1:${directNestOf(ENGINE_NEST_DEPTH)})`), A1_B2);
    assert.equal(answer(`=SUM(A1:${nestOf(ENGINE_NEST_DEPTH)})`), A1_B2);
  });
});

describe("the one door to evaluation", () => {
  const source = readFileSync(new URL("../../src/engine/passedReference.ts", import.meta.url), "utf8");
  const door = /export function readingOnce\([\s\S]*?\n}\n/.exec(source);

  it("is the only place passedReference.ts reads the injected evaluators", () => {
    assert.ok(door, "readingOnce is found");
    const outside = source.replace(door[0], "");
    assert.deepEqual(outside.match(/\.evaluate(?:KeepingTables)?\b/g), null);
    assert.ok(door[0].includes("reader.evaluate,") && door[0].includes("reader.evaluateKeepingTables,"));
  });
});

// Arguments an IFERROR or IFNA is read from: a value, a blank cell, a cell holding #N/A, errors, text, an omitted one.
const FALLBACK_ARGUMENTS = ["B2", "A11", "E8", "1/0", "NA()", "", "1", '"x"', "C3"];
const FALLBACK_CALLS = ["IFERROR", "IFNA"];
// Mostly the two arguments the calls take, sometimes one or three, which the calls reject.
const FALLBACK_ARITIES = [2, 2, 2, 2, 1, 3];
const FALLBACK_DEPTH = 3;
const FALLBACK_SAMPLES = 200;

/** An IFERROR or IFNA over generated arguments, each a value or another such call, `depth` deep at most. */
function fallbackCall(random: Random, depth: number): string {
  const argument = (): string => (depth > 1 && random() < 1 / 2 ? fallbackCall(random, depth - 1) : pick(random, FALLBACK_ARGUMENTS));
  const args = Array.from({ length: pick(random, FALLBACK_ARITIES) }, argument);
  return `${pick(random, FALLBACK_CALLS)}(${args.join(",")})`;
}

/** Every text a call is read from, itself included, an omitted argument left out. */
const textsOf = (text: string): string[] => [text, ...(callParts(text)?.args ?? []).filter((arg) => arg.trim() !== "").flatMap(textsOf)];

/** What each formula `texts` writes answers below a grid of numbers with #N/A in E8, an error read as its value. */
function engineValues(texts: readonly string[]): Map<string, FormulaValue> {
  const grid = GRID.map((row, at) => row.map((cell, col) => (at === 7 && col === 4 ? { v: "=NA()" } : cell)));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...grid, ...texts.map((text) => [{ v: `=${text}` }])] }]);
  assert.ok(sheet, "the sheet is calculated");
  return new Map(
    texts.map((text, at) => {
      const value = cellAt(sheet.data, ROWS + at, 0);
      return [text, isSpreadsheetError(value) ? spreadsheetError(value) : value];
    }),
  );
}

describe(`an IFERROR or IFNA read from its arguments (seed ${baseSeed})`, () => {
  it("answers what the engine evaluates the call to", () => {
    const random = seededRandom(baseSeed);
    const calls = Array.from({ length: FALLBACK_SAMPLES }, () => fallbackCall(random, FALLBACK_DEPTH));
    const values = engineValues([...new Set(calls.flatMap(textsOf))]);
    const engineValue = (text: string): FormulaValue => values.get(text) ?? assert.fail(`no value for ${text}`);
    const reader: PassingReader = {
      evaluate: engineValue,
      evaluateKeepingTables: engineValue,
      mayBeFollowed: () => true,
      mayAnswerTable: answersTable,
      takesLetArguments: () => true,
    };
    calls.forEach((call) => assert.deepEqual(readingOnce(reader).readOf(call), engineValue(call), `seed ${baseSeed}: ${call}`));
  });
});

describe("an omitted argument of an IFERROR or IFNA a chooser decides on", () => {
  it("is 0, as the call reads it, so the chooser picks as the IF spelling does", () => {
    expectAnswers([
      ["=SUM(A1:IFERROR(1/0,SWITCH(IFERROR(1/0,),0,B2,C3)))", A1_B2],
      ["=SUM(A1:IF(ISERROR(1/0),SWITCH(IF(ISERROR(1/0),0,1/0),0,B2,C3),1/0))", A1_B2],
      ["=ROWS(A1:IFNA(NA(),SWITCH(IFNA(NA(),),0,OFFSET(B2,0,0),OFFSET(C3,0,0))))", 2],
      ["=SUM(A1:IFERROR(,B2))", "#VALUE!"],
    ]);
  });
});

describe("a first argument that is a one-cell range", () => {
  it("is a reference, not a table, so IFERROR and IFNA pass it or, its error caught, their second", () => {
    expectAnswers([["=ROWS(A1:IFERROR(B2:B2,D5))", 2]]);
    assert.deepEqual(
      engineValues(["ROWS(A1:IFNA(E8:E8,D5))", "ROWS(A1:IFNA(SORT(E8:E8),D5))"]),
      new Map<string, FormulaValue>([
        ["ROWS(A1:IFNA(E8:E8,D5))", 5],
        ["ROWS(A1:IFNA(SORT(E8:E8),D5))", VALUE_ERROR],
      ]),
    );
  });
});
