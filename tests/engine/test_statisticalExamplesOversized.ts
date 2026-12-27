// Every Statistical function's registry example, with each of its ranges in turn swapped for a reference too large to
// lay out on an empty sheet, answers something other than #ERROR!: its readers read such a reference as its stored
// cells (#748). The sweep is generated from the registry, so a new function or example is swept too.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionRegistry } from "../../src/engine/registry.ts";
import { HUGE, onEmpty } from "./oversizedSheets.ts";

// A written range, perhaps sheet-qualified or absolute; one inside a quoted text is no range.
const RANGE = /(?<![\w$.!])(?:[A-Za-z_][\w.]*!)?\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+(?![\w(!])/g;
const UNKNOWN_ERROR = "#ERROR!";
const EMPTY_SHEET = HUGE.slice(0, HUGE.indexOf("!"));

// Swaps that still lay the reference out, each owned by another issue; they answer #ERROR! or run without answering.
const LEFT_OUT: ReadonlyMap<string, string> = new Map([
  ["INTERP(@, A2:A20, B2:B20)", "#736: x is one value, lifted element by element"],
  ['SPLINE(@, A2:A20, B2:B20, "natural")', "#736: x is one value, lifted element by element"],
  ['SPLINE(@, A2:A20, B2:B20, "pchip")', "#736: x is one value, lifted element by element"],
  ['KDE(B2:B100, @, "silverman")', "#736: x is one value, lifted element by element"],
  ["CUMPROD(1 + @)", "#850: an operator over the reference"],
  ["@ / CUMMAX(B2:B100) - 1", "#850: an operator over the reference"],
  ["RLE(@ > 0)", "#850: an operator over the reference"],
  ["MMULT(MMULT(TRANSPOSE(@), COVMATRIX(B2:E100)), H2:H5)", "#850: a nested TRANSPOSE of the reference"],
]);

// The functions #748 found answering #ERROR!; each must be reached by a swap handing it the reference directly.
const FOUND_IN_748 = [
  ...["KAPLANMEIER", "NELSONAALEN", "LOGRANK.TEST", "RMST", "CUMINC", "GRAY.TEST", "COXPH", "COXPH.PREDICT"],
  ...["AVERAGE.WEIGHTED", "MEDIAN.WEIGHTED", "PERCENTILE.WEIGHTED", "STDEV.WEIGHTED"],
  ...["AVERAGEA", "MAXA", "MINA", "VARA", "VARPA", "STDEVA", "STDEVPA", "COUNTUNIQUE", "COUNTUNIQUEIFS"],
  ...["CORRMATRIX", "COVMATRIX", "IMPUTE", "DESCRIBE", "VALUECOUNTS", "CLUSTER.SCORE", "ANOVA2", "VECTOR.AUTOREG", "JOHANSEN.TEST"],
  ...["INTERP2", "SMOOTHSPLINE", "FREQUENCY", "KDE", "INTERP", "SPLINE", "FORECAST.SCORE", "DM.TEST", "META.ANALYSIS"],
];

interface Swap {
  name: string;
  /** The example with one range written as `@`, the reference too large to lay out. */
  formula: string;
  /** The formula calculated: every other range read on the empty sheet, since on the formula's own sheet one holding its cell is circular. */
  calculated: string;
}

const isQuoted = (text: string, at: number): boolean => text.slice(0, at).split('"').length % 2 === 0;

const rangesOf = (example: string): RegExpExecArray[] => [...example.matchAll(RANGE)].filter((match) => !isQuoted(example, match.index));

const onEmptySheet = (range: string): string => (range.includes("!") ? range : `${EMPTY_SHEET}!${range}`);

/** The example with its `swapped`-th range written as `@` and every other range through `other`. */
function rewritten(example: string, ranges: readonly RegExpExecArray[], swapped: number, other: (range: string) => string): string {
  const parts: string[] = [];
  const end = ranges.reduce((from, match, at) => {
    parts.push(example.slice(from, match.index), at === swapped ? "@" : other(match[0]));
    return match.index + match[0].length;
  }, 0);
  parts.push(example.slice(end));
  return parts.join("");
}

/** The example once per range it writes, that range swapped for `@`. */
function swapsOf(name: string, example: string): Swap[] {
  const ranges = rangesOf(example);
  return ranges.map((_, at) => ({ name, formula: rewritten(example, ranges, at, (range) => range), calculated: rewritten(example, ranges, at, onEmptySheet) }));
}

const statisticalSwaps = (): Swap[] =>
  (functionRegistry.getFunctionsByCategory().get("Statistical") ?? []).flatMap(({ name, examples }) =>
    (examples ?? []).flatMap((example) => swapsOf(name, example)),
  );

/** The bracket depth before each character, outside quoted text. */
function depths(formula: string): number[] {
  const state = { depth: 0, quoted: false };
  return [...formula].map((character) => {
    const before = state.depth;
    if (character === '"') state.quoted = !state.quoted;
    if (!state.quoted && character === "(") state.depth += 1;
    if (!state.quoted && character === ")") state.depth -= 1;
    return before;
  });
}

/** Whether the formula is one call to `name`, handed `@` as a whole argument. */
function handsDirectly({ name, formula }: Swap): boolean {
  const before = depths(formula);
  const at = formula.indexOf("@");
  const oneCall = formula.startsWith(`${name}(`) && before.slice(name.length + 1).every((depth) => depth > 0) && formula.endsWith(")");
  const wholeArgument = /[(,]\s*$/.test(formula.slice(0, at)) && /^\s*[,)]/.test(formula.slice(at + 1));
  return oneCall && wholeArgument && before[at] === 1;
}

describe("Statistical registry examples on an empty reference too large to lay out (#748)", () => {
  const swaps = statisticalSwaps();

  it("answers no #ERROR! in any swap but those left out", () => {
    const failing = swaps.filter(({ formula, calculated }) => !LEFT_OUT.has(formula) && onEmpty(`=${calculated}`) === UNKNOWN_ERROR);
    assert.deepEqual(failing, []);
  });

  it("leaves out only swaps the registry still writes", () => {
    const written = new Set(swaps.map(({ formula }) => formula));
    assert.deepEqual(
      [...LEFT_OUT.keys()].filter((formula) => !written.has(formula)),
      [],
    );
  });

  it("swaps each written range once, and only a range", () => {
    const formulas = (example: string): string[] => swapsOf("F", example).map(({ formula }) => formula);
    assert.deepEqual(formulas("F($A$1:$B$2, Sheet1!A1:B2)"), ["F(@, Sheet1!A1:B2)", "F($A$1:$B$2, @)"]);
    assert.deepEqual(formulas('F(A1:B2, "A1:B2", AB1:B2C)'), ['F(@, "A1:B2", AB1:B2C)']);
    assert.deepEqual(
      swapsOf("F", "F(A1:A3, S!B1:B3)").map(({ calculated }) => calculated),
      ["F(@, S!B1:B3)", "F(S!A1:A3, @)"],
    );
  });

  it("tells a call handed the reference directly from one reading it through another", () => {
    const direct = (formula: string): boolean => handsDirectly({ name: "F", formula, calculated: formula });
    assert.deepEqual(["F(@)", "F(1, @ )", 'F(@, "(")'].map(direct), [true, true, true]);
    assert.deepEqual(["F(SUM(@))", "F(@) + 1", "F(1 + @)", "G(@)", "F(@ > 0)", "F(1)+F(@)"].map(direct), [false, false, false, false, false, false]);
  });

  it("hands every function #748 found the reference directly in a swap it calculates", () => {
    const reached = new Set(swaps.filter((swap) => !LEFT_OUT.has(swap.formula) && handsDirectly(swap)).map(({ name }) => name));
    assert.deepEqual(
      FOUND_IN_748.filter((name) => !reached.has(name)),
      [],
    );
  });
});
