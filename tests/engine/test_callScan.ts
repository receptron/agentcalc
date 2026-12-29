// The evaluator's scan for calls reads the whole formula (#1615): a call that starts late in a long
// formula is evaluated, where a fixed step count left it standing and the formula answered #NAME?
// ("Unknown name: __pow" once a `^` came first). The #NAME? message names the user's name, not the
// engine's power call. The generated check: `a^b`, however spaced, padded or nested, answers what
// POWER(a, b) answers, as in Excel. It prints its seed; rerun with CALL_SCAN_SEED=<seed>.
// A name with no "(" after it is passed whole (#939), so a long bare sheet name costs time in step with its length:
// the scan finds the same calls and unknown names as reading at every index does, over generated text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { advancedScan, callFoundAt, nameAt, unreadLength, type CallFound } from "../../src/engine/callScan.ts";
import { FUNCTION_NAME_SOURCE, nameStartBefore } from "../../src/engine/functionName.ts";
import { isCallableName } from "../../src/engine/registry.ts";
import { unresolvedName } from "../../src/engine/unresolvedName.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { maskStringLiterals } from "../../src/engine/expressionText.ts";
import { NAME_SOURCE } from "../../src/engine/nameCharacters.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

describe("unreadLength", () => {
  it("is what lies past the index", () => {
    assert.equal(unreadLength({ text: "1+LN(1)", at: 2 }), 5);
    assert.equal(unreadLength({ text: "1+LN(1)", at: 0 }), 7);
  });
  it("is nothing at or past the end, and for an empty text", () => {
    assert.equal(unreadLength({ text: "12", at: 2 }), 0);
    assert.equal(unreadLength({ text: "12", at: 5 }), 0);
    assert.equal(unreadLength({ text: "", at: 0 }), 0);
  });
});

describe("advancedScan", () => {
  it("takes the first point as it is", () => {
    const first = { text: "LN(1)", at: 0 };
    assert.equal(advancedScan(undefined, first), first);
  });
  it("takes a step of one character, or past a string literal", () => {
    assert.deepEqual(advancedScan({ text: "1+2", at: 0 }, { text: "1+2", at: 1 }), { text: "1+2", at: 1 });
    assert.deepEqual(advancedScan({ text: '"ab"+1', at: 0 }, { text: '"ab"+1', at: 4 }), { text: '"ab"+1', at: 4 });
  });
  it("takes a call written as a longer answer once the scan resumes after it", () => {
    const after = { text: "1+(0.693147180559945)+2", at: 21 };
    assert.equal(advancedScan({ text: "1+LN(2)+2", at: 2 }, after), after);
  });
  it("refuses a step that reads nothing", () => {
    assert.throws(() => advancedScan({ text: "1+2", at: 1 }, { text: "1+2", at: 1 }), /no progress at 1 of 3/);
  });
  it("refuses a step that leaves more to read", () => {
    assert.throws(() => advancedScan({ text: "1+2", at: 1 }, { text: "1+2", at: 0 }), /no progress/);
    assert.throws(() => advancedScan({ text: "LN(1)", at: 0 }, { text: "(0)+LN(1)", at: 0 }), /no progress/);
  });
  it("refuses a step from the end, and from an empty text", () => {
    assert.throws(() => advancedScan({ text: "12", at: 2 }, { text: "12", at: 3 }), /no progress/);
    assert.throws(() => advancedScan({ text: "", at: 0 }, { text: "", at: 0 }), /no progress/);
  });
});

describe("unresolvedName", () => {
  it("is the first name left", () => {
    assert.equal(unresolvedName("1+FOO"), "FOO");
    assert.equal(unresolvedName("税率*2"), "税率");
    assert.equal(unresolvedName("A.B+1"), "A.B");
  });
  it("passes over the engine's power and join calls", () => {
    assert.equal(unresolvedName("__pow(2)(2)+FOO"), "FOO");
    assert.equal(unresolvedName("__pow(__pow(2)(3))(BAR)"), "BAR");
    assert.equal(unresolvedName('__cut(""+__text(1))+BAZ'), "BAZ");
  });
  it("reports an engine name when it is the only one left, as a typed one is", () => {
    assert.equal(unresolvedName("__pow(2)(3)"), "__pow");
    assert.equal(unresolvedName("__text(1)"), "__text");
  });
  it("reads no name inside a string literal", () => {
    assert.equal(unresolvedName('"FOO"+__pow(2)(2)+BAR'), "BAR");
    assert.equal(unresolvedName('"FOO"+1'), undefined);
  });
  it("is undefined when no name is left", () => {
    assert.equal(unresolvedName("1+(2)*3"), undefined);
    assert.equal(unresolvedName(""), undefined);
  });
  it("still finds a name where only an exponent marker is left, as the check always did", () => {
    assert.equal(unresolvedName("1e5,2"), "e5");
  });
  it("reads no exponent marker as a name, but keeps a name holding digits whole", () => {
    assert.equal(unresolvedName("1e5+FOO"), "FOO");
    assert.equal(unresolvedName("2.5E-3*BAR"), "BAR");
    assert.equal(unresolvedName("1+ABC1E2"), "ABC1E2");
    assert.equal(unresolvedName(".5e2+X"), "X");
  });
  it("reads a name written right after a number whole", () => {
    assert.equal(unresolvedName("__pow(2)(2)+1X"), "X");
    assert.equal(unresolvedName("__pow(2)(2)+1FOO"), "FOO");
    assert.equal(unresolvedName("1e5FOO"), "FOO");
  });
});

/** The answer and the first error message of a formula alone in A1. */
function answerWithMessage(formula: string): { value: unknown; message: string | undefined } {
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] });
  return { value: sheet.data[0]?.[0], message: sheet.errors[0]?.error };
}

const ISSUE_FORMULA = "=(1*(1/1 + (1 + 1)/0.5 + ((1 + 1)*0.5 - 1*0.5)/0.5^2)*(1*0.5*1)^2 - 2*1*((1 + 1)*1 + 1*0.5/0.5)*1*0.5*LN(1))";
const MANY_TERMS = 200;

describe("a call late in a long formula", () => {
  it("is evaluated, however the formula is spaced", () => {
    assert.equal(formulaValue(ISSUE_FORMULA), 1.75);
    assert.equal(formulaValue(ISSUE_FORMULA.replaceAll(" ", "")), 1.75);
    assert.equal(formulaValue(ISSUE_FORMULA.replaceAll(" ", "  ")), 1.75);
  });
  it("is evaluated with no ^ in the formula", () => {
    assert.equal(formulaValue(`=${"1 + ".repeat(MANY_TERMS)}LN(1)`), MANY_TERMS);
    assert.equal(formulaValue(`=${"ABS(-1)+".repeat(MANY_TERMS)}0`), MANY_TERMS);
  });
  it("still answers #NAME? for an unknown name, naming it", () => {
    assert.deepEqual(answerWithMessage("=2^2+FOO"), { value: "#NAME?", message: "Unknown name: FOO" });
    assert.deepEqual(answerWithMessage("=2^2+1FOO"), { value: "#NAME?", message: "Unknown name: FOO" });
    assert.deepEqual(answerWithMessage(`=${"1 + ".repeat(MANY_TERMS)}2^2*BAR`), { value: "#NAME?", message: "Unknown name: BAR" });
    assert.equal(formulaValue("=__pow(2)(3)"), "#NAME?");
  });
});

const BASES = ["2", "3", "0.5", "10", "0", "-2", "(-2)", "(-0.5)", "1.5"];
const EXPONENTS = ["2", "3", "0.5", "-1", "0", "-2", "(-0.5)", "1"];
const LATE_CALLS = ["LN(1)", "ABS(0)", "SIN(0)", "0*PI()"];
const LONGEST_PADDING = 60;
const TRIALS = 150;

/** `text` with a random run of spaces, possibly none, on each side. */
function spaced(random: Random, text: string): string {
  const pad = (): string => " ".repeat(Math.floor(random() * 3));
  return `${pad()}${text}${pad()}`;
}

/** An operand written both ways: plain, or through ABS so a call sits inside the chain. */
function operandPair(random: Random, values: readonly string[]): { caret: string; power: string } {
  const value = pick(random, values);
  if (random() < 0.5) return { caret: spaced(random, value), power: value };
  const called = `ABS(${value})`;
  return { caret: spaced(random, called), power: called };
}

/** A power chain of one or two links, written with ^ and with POWER; Excel reads ^ left to right. */
function powerPair(random: Random): { caret: string; power: string } {
  const base = operandPair(random, BASES);
  const links = 1 + Math.floor(random() * 2);
  return Array.from({ length: links }).reduce<{ caret: string; power: string }>((chain) => {
    const exponent = operandPair(random, EXPONENTS);
    return { caret: `${chain.caret}^${exponent.caret}`, power: `POWER(${chain.power},${exponent.power})` };
  }, base);
}

/** `0+` terms and spaces ahead of the chain, a call answering 0 after it: neither changes the answer. */
function padded(random: Random, chain: string): string {
  const terms = Array.from({ length: Math.floor(random() * LONGEST_PADDING) }, () => spaced(random, "0+")).join("");
  return `=${terms}(${chain})${spaced(random, "+")}${pick(random, LATE_CALLS)}`;
}

const seed = Number(process.env["CALL_SCAN_SEED"] ?? Date.now() % 1_000_000);

const TEXT_PIECES = ["FOO", "税率", "A.B", "__pow(", "__text(", "__cut(", "1e5", "2.5E-3", "1FOO", '"BAR"', '"__pow("', "&", "(", ")", "1", " "];
const LONGEST_TEXT = 12;
const ANY_NAME = new RegExp(NAME_SOURCE, "u");
const ENGINE_NAMES = new Set(["__pow", "__text", "__cut"]);

describe(`unresolvedName over generated text (seed ${seed}; rerun with CALL_SCAN_SEED=${seed})`, () => {
  it("finds a name exactly when a name-like run is left, the user's first when there is one", () => {
    forTrials(seed, TRIALS, (random) => {
      const text = Array.from({ length: Math.floor(random() * LONGEST_TEXT) }, () => pick(random, TEXT_PIECES)).join("+");
      const masked = maskStringLiterals(text);
      const name = unresolvedName(text);
      assert.equal(name === undefined, ANY_NAME.exec(masked) === null, text);
      if (name !== undefined) assert.ok(masked.includes(name), text);
      const userName = /(?:FOO|税率|A\.B)/u.exec(masked)?.[0];
      if (userName !== undefined && !ENGINE_NAMES.has(name ?? "")) assert.equal(name, userName, text);
    });
  });
});

describe(`a^b answers POWER(a, b) (seed ${seed}; rerun with CALL_SCAN_SEED=${seed})`, () => {
  it("however the chain is spaced, padded or nested, with a call after it", () => {
    forTrials(seed, TRIALS, (random) => {
      const { caret, power } = powerPair(random);
      const formula = padded(random, caret);
      const expected = formulaValue(`=${power}`);
      const actual = formulaValue(formula);
      assert.notEqual(actual, "#NAME?", formula);
      assert.equal(actual, expected, `${formula} vs =${power}`);
    });
  });
});

describe("nameAt", () => {
  it("reads a function name as far as it goes, dotted parts included, in either case", () => {
    assert.deepEqual(nameAt("1+sum(2)", 2), { name: "sum", end: 5 });
    assert.deepEqual(nameAt("T.DIST.2T(1)", 0), { name: "T.DIST.2T", end: 9 });
    assert.deepEqual(nameAt("Sheet_1!A1", 0), { name: "Sheet_1", end: 7 });
    assert.deepEqual(nameAt("A..B(", 0), { name: "A", end: 1 });
  });
  it("is null where no name starts: a digit, `_`, `.`, a letter of another script, the end", () => {
    ["1A", "_A", ".A", "税A", "éA", ""].forEach((text) => assert.equal(nameAt(text, 0), null, text));
    assert.equal(nameAt("AB", 2), null);
  });
});

describe("callFoundAt", () => {
  it("finds a call of a callable name standing alone", () => {
    assert.deepEqual(callFoundAt("1+SUM(2)", 2, isCallableName), { call: "SUM" });
    assert.deepEqual(callFoundAt("STDEV.S(1,2)", 0, isCallableName), { call: "STDEV.S" });
  });
  it("finds a called name written inside a longer one, named from its start", () => {
    assert.deepEqual(callFoundAt("XSUM(1)", 1, isCallableName), { insideName: "XSUM" });
    assert.deepEqual(callFoundAt("税SUM(1)", 1, isCallableName), { insideName: "税SUM" });
    assert.deepEqual(
      callFoundAt("A..B(1)", 3, () => false),
      { insideName: "A..B" },
    );
  });
  it("passes a name with no ( after it whole", () => {
    assert.deepEqual(callFoundAt("Sheet1!A1", 0, isCallableName), { next: 6 });
    assert.deepEqual(callFoundAt("SUM (1)", 0, isCallableName), { next: 3 });
    assert.deepEqual(
      callFoundAt("A..B(1)", 0, () => false),
      { next: 1 },
    );
  });
  it("reads on by one character past a name it cannot call, or where no name starts", () => {
    assert.deepEqual(
      callFoundAt("FOO(1)", 0, () => false),
      { next: 1 },
    );
    assert.deepEqual(callFoundAt("1+2", 1, isCallableName), { next: 2 });
  });
});

const CALL_AT = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\(`, "i");

/** What reading at `at` alone finds, as the scan read before it passed names whole: the reference the property holds to. */
function foundReadingEveryIndex(text: string, at: number, isCallable: (name: string) => boolean): CallFound {
  const calledName = CALL_AT.exec(text.slice(at))?.[1];
  if (calledName === undefined) return { next: at + 1 };
  const nameStart = nameStartBefore(text, at);
  if (nameStart < at) return { insideName: text.slice(nameStart, at + calledName.length) };
  return isCallable(calledName) ? { call: calledName } : { next: at + 1 };
}

/** The calls and unknown name the scan finds in `text`, each step told by `find`. */
function scanTrace(text: string, find: (at: number) => CallFound): string[] {
  const trace: string[] = [];
  const point = { at: 0 };
  while (point.at < text.length) {
    const found = find(point.at);
    if ("insideName" in found) return [...trace, `unknown ${found.insideName}`];
    if ("call" in found) trace.push(`${found.call} at ${point.at}`);
    point.at = "next" in found ? found.next : point.at + 1;
  }
  return trace;
}

const SCAN_PIECES = [
  "A",
  "b",
  "M",
  "1",
  "_",
  ".",
  "..",
  "(",
  ")",
  "!",
  "+",
  " ",
  "é",
  "税",
  "𠮷",
  "$",
  "SUM",
  "sum",
  "T.DIST",
  "STDEV.S",
  "FOO",
  "X_1",
  "A1",
  "Sheet1",
];
const LONGEST_SCAN_TEXT = 30;
const LONGEST_RUN = 40;
const RUN_CHANCE = 0.15;
const SCAN_TRIALS = 400;
const callableNames: readonly [string, (name: string) => boolean][] = [
  ["the registry's", isCallableName],
  ["every", () => true],
  ["no", () => false],
];

/** Pieces of names, calls and operators, a piece now and then repeated into a long run. */
function scanText(random: Random): string {
  const piece = (): string => pick(random, SCAN_PIECES).repeat(random() < RUN_CHANCE ? 1 + Math.floor(random() * LONGEST_RUN) : 1);
  return Array.from({ length: 1 + Math.floor(random() * LONGEST_SCAN_TEXT) }, piece).join("");
}

describe(`callFoundAt over generated text (seed ${seed}; rerun with CALL_SCAN_SEED=${seed})`, () => {
  callableNames.forEach(([label, isCallable]) => {
    it(`finds what reading at every index finds, with ${label} name callable`, () => {
      forTrials(seed, SCAN_TRIALS, (random) => {
        const text = scanText(random);
        const expected = scanTrace(text, (at) => foundReadingEveryIndex(text, at, isCallable));
        assert.deepEqual(
          scanTrace(text, (at) => callFoundAt(text, at, isCallable)),
          expected,
          text,
        );
      });
    });
  });
});

const SHEET_PIECES = ["M", "Sheet", "a", "Z9", "_", ".", "1", "é", "税", "X_1", "SUM", "T.DIST", "FOO"];
const LONGEST_SHEET_PIECES = 5;
const SHEET_TRIALS = 60;

/** A sheet name Excel takes unquoted: a letter first, then any of the pieces. */
const sheetName = (random: Random): string =>
  ["S", ...Array.from({ length: Math.floor(random() * LONGEST_SHEET_PIECES) }, () => pick(random, SHEET_PIECES))].join("");

/** The answers of `formulas` in a sheet beside one named `name` holding a number and an error. */
function answersBeside(name: string, formulas: readonly string[]): unknown[] {
  const sheets = [
    { name: "Main", data: [formulas.map((v) => ({ v }))] },
    { name, data: [[{ v: "3" }, { v: "=1/0" }]] },
  ];
  return new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data[0] ?? [];
}

describe(`a bare sheet name answers what the quoted one does (seed ${seed}; rerun with CALL_SCAN_SEED=${seed})`, () => {
  it("in references, ranges and calls over them, for the sheet there and for one missing", () => {
    forTrials(seed, SHEET_TRIALS, (random) => {
      const name = sheetName(random);
      const named = random() < 0.5 ? name : `${name}X`;
      const written = (sheet: string): string[] => [`=${sheet}!A1`, `=SUM(${sheet}!A1:B1)`, `=IFERROR(${sheet}!B1,7)`, `=LEN("${name}")+${sheet}!A1`];
      assert.deepEqual(answersBeside(named, written(name)), answersBeside(named, written(`'${name}'`)), name);
    });
  });
});

const LONG_NAME_LENGTH = 100_000;
const GENEROUS_MS = 5_000;

describe("a long bare sheet name", () => {
  it("is read in time in step with its length, where reading at every index took many times the bound", () => {
    const started = performance.now();
    const [answer] = answersBeside("Data", [`=IFERROR(${"M".repeat(LONG_NAME_LENGTH)}!A1,7)`]);
    assert.equal(answer, 7);
    assert.ok(performance.now() - started < GENEROUS_MS, `took ${Math.round(performance.now() - started)} ms`);
  });
});
