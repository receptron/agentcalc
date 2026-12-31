// What reading an IFERROR, IFNA or LET beside `:` evaluates (passedReference.ts): only plain references, a LET whose
// values are all plain references, a catcher's first argument that draws or answers a value by its grammar (#712), and
// the arguments of a drawing pick in that first, as its handler reads them (#989), so a plain nest costs what it costs
// on main (#277) and a LET-bound one what its IF form costs. Rerun with PASSED_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directlyPassed, type PassingReader } from "../../src/engine/passedReference.ts";
import { isPlainReference, plainLetReference } from "../../src/engine/plainLetReference.ts";
import { answersValueByGrammar } from "../../src/engine/valueGrammar.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { A1_B2, GRID, ROWS } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { takesChoiceArguments } from "../../src/engine/answeredReferences.ts";
import { wholeCall } from "../../src/engine/heldDecisions.ts";

const baseSeed = Number(process.env["PASSED_REFERENCE_SEED"] ?? Date.now() % 1_000_000);
const takes = (): boolean => true;
const answersValue = (text: string): boolean => answersValueByGrammar(text, (name) => functionRegistry.isBuiltIn(name));

// Arguments a generated call is built from: plain cells and ranges, values, errors, groupings and calls.
const LEAVES = ["B2", "A11", "F8", "Sheet2!A1", "B2:C3", "B2:B2", "7", "1/0", "NA()", "(B2)", "", "SUM(B2)", "RAND()", "OFFSET(C3,0,0)"];
const CALLS = ["IFERROR", "IFNA", "LET", "IF"];
const CALL_DEPTH = 3;
const SAMPLES = 400;

/** An argument: a leaf, or a generated call `depth` deep at most. */
const argumentOf = (random: Random, depth: number): string => (depth > 1 && random() < 1 / 3 ? generatedCall(random, depth - 1) : pick(random, LEAVES));

/** A generated IFERROR, IFNA, LET or IF call, sometimes with a count of arguments it does not take. */
function generatedCall(random: Random, depth: number): string {
  const name = pick(random, CALLS);
  if (name === "LET") return `LET(x,${argumentOf(random, depth)},${pick(random, ["x", argumentOf(random, depth)])})`;
  const args = Array.from({ length: pick(random, [2, 2, 2, 1, 3]) }, () => argumentOf(random, depth));
  return `${name}(${args.join(",")})`;
}

/** A reader that records each text it is asked to evaluate, answering `answer`. */
function recordingReader(answer: CellValue = 0): { reader: PassingReader; evaluated: string[] } {
  const evaluated: string[] = [];
  const reader: PassingReader = {
    evaluateKeepingTables: (text) => {
      evaluated.push(text);
      return answer;
    },
    takesLetArguments: takes,
    letReference: () => null,
    namesMissingSheet: () => false,
    answersAlike: (text) => !text.includes("RAND"),
    answersValue: answersValue,
    readsAnewAhead: true,
    readsValueAhead: true,
    readsPicksAhead: true,
    takesChoiceArguments,
    liftsOverTable: () => false,
    holdsWrittenValues: () => true,
    widened: (reference) => reference,
    passesErrors: false,
    passesDecidedErrors: false,
    passesPlainLetsUnread: false,
  };
  return { reader, evaluated };
}

const PICKS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);

/** Each argument of the pick `text` is, and of every pick among them; none for any other text. */
function pickArguments(text: string): string[] {
  const parts = wholeCall(text);
  return parts === null || !PICKS.has(parts.name) ? [] : parts.args.flatMap((arg) => [arg.trim(), ...pickArguments(arg)]);
}

/** Whether reading `call` may evaluate `text`. A pick's argument is permitted whether or not it decides or is picked:
 *  which it is depends on values, and the pick suite (test_passedReferencePick.ts) pins the order. */
function mayEvaluate(call: string, text: string): boolean {
  if (isPlainReference(text) || plainLetReference(text, takes) !== null || text.includes("RAND") || answersValue(text)) return true;
  const parts = wholeCall(call);
  return parts !== null && CATCHERS.has(parts.name) && pickArguments(parts.args[0] ?? "").includes(text.trim());
}

/** The texts reading `call` evaluates, in order, each answering `answer`. */
function evaluatedBy(call: string, answer: CellValue = 0): string[] {
  const { reader, evaluated } = recordingReader(answer);
  directlyPassed(call, reader);
  return evaluated;
}

describe(`what an IFERROR, IFNA or LET beside \`:\` evaluates (seed ${baseSeed})`, () => {
  it("is only plain references, a LET whose values are all plain references, a catcher's first argument that draws or answers a value, and a drawing pick's arguments there", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: SAMPLES }, () => generatedCall(random, CALL_DEPTH)).forEach((call) =>
      evaluatedBy(call).forEach((text) => assert.ok(mayEvaluate(call, text), `seed ${baseSeed}: ${call} evaluates ${text}`)),
    );
  });

  // PASSED_REFERENCE_SEED=864115 drew the first: a drawing pick's deciding argument is read as its handler reads it.
  // Each case: the call, and what it evaluates where every text answers 0 (a false deciding argument), then 1.
  it("reads a drawing pick's deciding arguments once each, then the argument it picks", () => {
    const cases: readonly (readonly [string, readonly string[], readonly string[]])[] = [
      ["IFNA(IF(7,RAND()),B2)", ["7"], ["7", "RAND()"]],
      ["IFNA(IF((B2),RAND()),Sheet2!A1)", ["(B2)"], ["(B2)", "RAND()"]],
      ["IFNA(IF(IF(Sheet2!A1,B2),RAND()),B2)", ["IF(Sheet2!A1,B2)"], ["IF(Sheet2!A1,B2)", "RAND()"]],
      ["IFERROR(IF(IF(SUM(B2),7),IF(A11,A11,RAND())),A11)", ["IF(SUM(B2),7)"], ["IF(SUM(B2),7)", "A11", "A11"]],
      ["IFNA(IF(7,IF(8,RAND())),B2)", ["7"], ["7", "8", "RAND()"]],
    ];
    cases.forEach(([call, ...reads]) =>
      reads.forEach((expected, answer) => {
        assert.deepEqual(evaluatedBy(call, answer), expected, `${call} answering ${answer}`);
        expected.forEach((text) => assert.ok(mayEvaluate(call, text), `${call} may evaluate ${text}`));
      }),
    );
  });

  it("permits a pick's argument only inside a catcher's first argument", () => {
    assert.equal(mayEvaluate("IFNA(B2,IF(7,RAND()))", "7"), false);
    assert.equal(mayEvaluate("IF(IF(7,RAND()),B2)", "7"), false);
    assert.equal(mayEvaluate("IFNA(SUM(IF(7,RAND())),B2)", "7"), false);
  });
});

const counted = { calls: 0 };
// TEST.COUNTED(x): x, each evaluation of it counted.
functionRegistry.register({
  name: "TEST.COUNTED",
  minArgs: 1,
  maxArgs: 1,
  handler: ([arg = ""], context) => {
    counted.calls += 1;
    return context.evaluateFormula(arg);
  },
});

const always = (value: CellValue) => (): CellValue => value;
// Each level's SUM is #VALUE! where the level inside it answers a number, which the next level's IFERROR catches.
const caughtEveryOtherLevel = (depth: number): CellValue => (depth % 2 === 0 ? A1_B2 : "#VALUE!");

// A nest: its core, how each level wraps the one inside, what it answers at a depth and how often origin/main
// evaluates its core, the same at every depth.
const NESTS: readonly (readonly [string, string, (inner: string) => string, (depth: number) => CellValue, number])[] = [
  ["a value nest with a chooser fallback", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(${inner},IF(TRUE,0,1)))`, always("#VALUE!"), 1],
  ["a value nest round IFNA", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFNA(${inner},0))`, always("#VALUE!"), 1],
  ["a nest with a reference fallback", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(${inner},B2))`, caughtEveryOtherLevel, 1],
  ["a nest of quotients with a reference fallback", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(${inner}/0,B2))`, always(A1_B2), 1],
  ["a chooser passing the nest", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(IF(FALSE,B2,${inner}),0))`, always("#VALUE!"), 1],
  ["a plain first cell with the nest second", "TEST.COUNTED(B2)", (inner) => `SUM(A1:IFERROR(B2,SUM(${inner})))`, always(A1_B2), 0],
];
const NEST_DEPTHS = [1, 2, 3, 4, 5, 6, 8];

/** How often the core of `formula` is evaluated in one calculation of it, and what it answers. */
function countedAnswer(formula: string): { calls: number; answer: CellValue } {
  counted.calls = 0;
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...GRID.map((row) => [...row]), [{ v: formula }]] }]);
  assert.ok(sheet, "the sheet is calculated");
  return { calls: counted.calls, answer: cellAt(sheet.data, ROWS, 0) };
}

describe("a nest of IFERRORs or IFNAs beside the range operator, calculated by the engine", () => {
  NESTS.forEach(([title, core, wrap, expected, readsOnMain]) => {
    it(`evaluates its core as often as main does at every depth: ${title}`, () =>
      NEST_DEPTHS.forEach((depth) => {
        const formula = `=${Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), core)}`;
        const { calls, answer } = countedAnswer(formula);
        assert.deepEqual(answer, expected(depth), formula);
        assert.equal(calls, readsOnMain, `depth ${depth}`);
      }));
  });

  // Main decides a choice beside `:` ahead wherever it stands, reached or not; a value first is read once there alike.
  it("reads a value first in a position never reached once, as main reads a choice beside `:` there", () => {
    ["=NA()+SUM(A1:IFERROR(TEST.COUNTED(1)/0,A3))", "=NA()+SUM(A1:IF(TEST.COUNTED(1)=1,A3,A2))", "=OFFSET(1,SUM(A1:IFERROR(TEST.COUNTED(1)/0,A3)),0)"].forEach(
      (formula) => assert.equal(countedAnswer(formula).calls, 1, formula),
    );
  });

  // A LET binding is evaluated more than once on main whatever it holds; a catcher there costs what an IF there costs.
  it("reads the core of a LET-bound nest as often as the same nest written with IF", () => {
    const bound =
      (wrap: (inner: string) => string): ((depth: number) => string) =>
      (depth) =>
        `=${Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), "TEST.COUNTED(1)")}`;
    const caught = bound((inner) => `SUM(LET(x,A1:IFERROR(${inner}/0,A3),x))`);
    const chosen = bound((inner) => `SUM(LET(x,A1:IF(${inner}>0,A3,A2),x))`);
    [1, 2, 3].forEach((depth) => assert.deepEqual(countedAnswer(caught(depth)), countedAnswer(chosen(depth)), `depth ${depth}`));
  });

  it("evaluates nothing inside a call refused for its argument count, as main does", () => {
    ["=ADDRESS(A1:IFERROR(SUM(A1:IFERROR(TEST.COUNTED(1)/0,A3)),A3))", "=OFFSET(A1:IFERROR(TEST.COUNTED(1)/0,A3))"].forEach((formula) =>
      assert.deepEqual(countedAnswer(formula), { calls: 0, answer: "#ERROR!" }, formula),
    );
  });
});
