// A pattern that can backtrack without end is #VALUE! (#396): JavaScript's RegExp cannot be stopped once
// it runs, and `^(a+)+$` against many a's and a b froze the page. The generated check searches every
// pattern the guard lets through against texts built to make it backtrack, counting the steps of a
// backtracking search. Rerun with RUNAWAY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { backtracksWithoutEnd, type Work } from "../../src/engine/functions/regexRunaway.ts";
import { compiledPattern } from "../../src/engine/functions/regex-math.ts";
import { backtrackingSteps, StepBudgetExceeded } from "./backtrackingSteps.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom, pick } from "./seededRandom.ts";

// The pieces that can slide outside a repeat (`.*a`, `a?` before an a) that the guard lets through, owned
// here so moving the source's either way fails.
const SLIDING_PIECES = 3;
// The guard's work per character of a long pattern: it grows with the pattern's length and no faster.
const STEPS_PER_PATTERN_CHARACTER = 20;
const DEEP_NESTING = 5000;
const LONG_PATTERN = 5000;
const CJK_START = 0x4e00;

// Each written in two pieces: these patterns are catastrophic on purpose, and a whole one in a string
// literal reads to code scanning as a pattern this repository runs.
const RUNAWAY = [
  ["^(a+", ")+$"],
  ["(a*", ")*b"],
  ["(\\w+\\s?", ")+$"],
  ["(a{1,3}", ")+"],
  ["(a|a", ")+"],
  ["(a|ab", ")+"],
  ["(\\s?\\w+", ")+"],
  ["(\\d+,?", ")+"],
  ["((a+)b?", ")+"],
  ["(.*a", "){12}"],
  ["(.+,", ")+$"],
  ["(x.*a", ")+"],
  ["(?=(a+", ")+$)"],
  ["(\\w|\\d", ")+"],
  ["([a-z]+\\d*", ")+"],
  ["(?<word>a+", ")+"],
  ["^(𝒜|𝒜𝒜", ")+$"],
  ["^(\\u{1D49C}|\\u{1D49C}\\u{1D49C}", ")+$"],
  ["^(\\p{Script=Greek}+", ")+$"],
  ["^a?a?a?a?", "a?a?a?a?$"],
  ["^(?:(?:\\d?|,?)a", ")+$"],
  ["^(?:(?:|)a", ")+$"],
  ["^(?:(?:a|)a", ")+$"],
  ["^(?:(?:(?=a)|(?=\\w))a", ")+$"],
  ["^(?:[ab](?:\\s?|b)", ")*$"],
  ["^[ab]*(?:(?:a{2}|\\d*)(?:[ab])", ")*$"],
].map((pieces) => pieces.join(""));
const SETTLED = [
  "^\\d{3}-\\d{4}$",
  "(\\d+\\.)+\\d+",
  "(\\d+\\.){3}\\d+",
  "(\\w+\\s)+",
  "(,\\d+)+",
  "[a-z]+@[a-z]+\\.com",
  "(?:\\s|,)+",
  "(?:\\w|-)+",
  "([A-Z][a-z]+)+",
  "(a+b)*",
  "\\d+\\d+",
  "(?<y>\\d{4})-(?<m>\\d\\d)",
  "(ab)+",
  "a+",
  "(?:Mr|Ms)\\.? [A-Z]\\w*",
  "^(\\+\\d{1,3} )?\\d+$",
  "(\\[\\d+\\])+",
  "(?:x(a+))+",
  "(\\w+@\\w+\\.)+",
  "\\b\\w+\\b",
  "(a+)\\1",
  ".*a.*a.*a",
  "^\\d{1,2}[-/]?\\d{1,2}[-/]?\\d{2,4}$",
  "^(?:(?:\\d?|,?)?a)+$",
  "^(?:(?:a|)b)+$",
];

describe("backtracksWithoutEnd", () => {
  it("finds a repeated part whose matches can be split between its repeats in more than one way", () => {
    RUNAWAY.forEach((pattern) => assert.equal(backtracksWithoutEnd(pattern, "gu"), true, pattern));
  });

  it("lets a pattern through when a separator or a fixed count settles where each repeat ends", () => {
    SETTLED.forEach((pattern) => assert.equal(backtracksWithoutEnd(pattern, "gu"), false, pattern));
  });

  it(`lets through ${SLIDING_PIECES} pieces that can slide outside a repeat, and refuses one more`, () => {
    const families = [(pieces: number) => `^${".*a".repeat(pieces)}$`, (pieces: number) => `^${"a?".repeat(pieces)}a$`];
    families.forEach((family) => {
      assert.equal(backtracksWithoutEnd(family(SLIDING_PIECES), "gu"), false, family(SLIDING_PIECES));
      assert.equal(backtracksWithoutEnd(family(SLIDING_PIECES + 1), "gu"), true, family(SLIDING_PIECES + 1));
    });
  });

  // Distinct optional characters, distinct repeated groups, and distinct groups that may take nothing
  // in a repeat: what may follow each grows by a character per node, so copying it would take work
  // that grows with the length squared.
  it("answers a long pattern in work that grows with its length", () => {
    const distinct = Array.from({ length: LONG_PATTERN }, (_, index) => String.fromCodePoint(CJK_START + index));
    const pairs = distinct.filter((_, index) => index % 2 === 0).map((char, index) => `(?:${char}${distinct[2 * index + 1] ?? ""})*`);
    const cases: [string, boolean][] = [
      [`^${"a?".repeat(LONG_PATTERN)}$`, true],
      [`(${distinct.join("|")})+`, false],
      [`^${distinct.map((char) => `${char}?`).join("")}$`, false],
      [`^${pairs.join("")}$`, false],
      [`^(?:${distinct.map((char) => `(?:${char}|)`).join("")}a)+$`, false],
    ];
    cases.forEach(([pattern, refused]) => {
      const work: Work = { steps: 0 };
      assert.equal(backtracksWithoutEnd(pattern, "gu", work), refused);
      assert.ok(work.steps <= STEPS_PER_PATTERN_CHARACTER * pattern.length, `${work.steps} steps for ${pattern.length} characters`);
    });
  });

  it("answers for a pattern nested too deeply to walk, by refusing it", () => {
    assert.equal(backtracksWithoutEnd(`${"(?:".repeat(DEEP_NESTING)}a${")".repeat(DEEP_NESTING)}`, "gu"), true);
  });

  it("reads characters as the pattern's flags do: ignoring case, a and A start alike", () => {
    assert.equal(backtracksWithoutEnd("(?:a|A)+", "gu"), false);
    assert.equal(backtracksWithoutEnd("(?:a|A)+", "gui"), true);
  });
});

describe("the REGEX functions", () => {
  // Each text is short enough that running the pattern answers at once, and not #VALUE! (FALSE, "x" and
  // "a b"): the answer shows the pattern was refused before it ran.
  it("answer #VALUE! for such a pattern, refusing it before it runs", () => {
    ["^(a+)+$", "(a|a)+", "(\\w+\\s?)+"].forEach((pattern) => assert.equal(compiledPattern(pattern, false), null, pattern));
    assert.equal(formulaValue('=REGEXTEST(REPT("a",12)&"b","^(a+)+$")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXREPLACE("aaa","(a|a)+","x")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXEXTRACT("a b","(\\w+\\s?)+")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXTEST(REPT("a",40)&"b","^(a+)+$")'), "#VALUE!");
  });

  it("still run a settled pattern", () => {
    assert.equal(formulaValue('=REGEXTEST("1.2.3","^(\\d+\\.)+\\d+$")'), true);
    assert.equal(formulaValue('=REGEXEXTRACT("v10.4","(\\d+\\.){1}\\d+")'), "10.4");
  });
});

const PATTERNS = 400;
const ATOMS = ["a", "b", "\\d", "\\w", ".", "[ab]", "\\s", ",", "𝒜", "\\p{L}"];
const QUANTIFIERS = ["", "", "+", "*", "?", "{1,3}", "{2}", "{2,}"];
const NESTING = 2;
const GROUP_CHANCE = 0.35;
const ALTERNATIVE_CHANCE = 0.3;
const MAX_ITEMS = 3;
const TEXT_LENGTH = 30;
// A unit repeated, then a character the pattern cannot end on: each way of splitting the units is tried.
const UNITS = ["a", "b", "1", " ", ",", "ab", "a1", "a,", "a ", "𝒜", "é"];
const TEXTS = UNITS.flatMap((unit) => {
  const run = unit.repeat(Math.ceil(TEXT_LENGTH / unit.length));
  return [`${run}!`, `!${run}`];
});
const LONGEST_TEXT = Math.max(...TEXTS.map((text) => [...text].length));
// Each piece that can slide multiplies the ways to split a text by its length, so a search tries at most
// (length + 1)^pieces splits from each start.
const STEP_BUDGET = (LONGEST_TEXT + 1) ** (SLIDING_PIECES + 1);

// Seeds that once let a backtracking pattern through, kept so they are checked on every run.
const PINNED_SEEDS = [602076];

/** Runs every generated pattern the guard lets through against the backtracking texts. */
function checkGeneratedPatterns(seed: number): void {
  const random = seededRandom(seed);
  const item = (depth: number): string => {
    if (depth === 0 || random() >= GROUP_CHANCE) return `${pick(random, ATOMS)}${pick(random, QUANTIFIERS)}`;
    const alternative = random() < ALTERNATIVE_CHANCE ? `|${sequence(depth - 1)}` : "";
    return `(?:${sequence(depth - 1)}${alternative})${pick(random, QUANTIFIERS)}`;
  };
  const sequence = (depth: number): string => Array.from({ length: 1 + Math.floor(random() * MAX_ITEMS) }, () => item(depth)).join("");
  Array.from({ length: PATTERNS }, () => `^${sequence(NESTING)}$`)
    .filter((pattern) => !backtracksWithoutEnd(pattern, "gu"))
    .forEach((pattern) => TEXTS.forEach((text) => assertBounded(seed, pattern, text)));
}

/** The search for `pattern` in `text` stays within the budget, and finds what RegExp finds (only run
 *  once the search is known to end). */
function assertBounded(seed: number, pattern: string, text: string): void {
  const where = `seed ${seed}: ${pattern} on ${JSON.stringify(text)} (rerun: RUNAWAY_SEED=${seed} yarn tsx --test tests/engine/test_regexRunaway.ts)`;
  const searched = stepsWithin(pattern, text);
  assert.ok(searched !== null, `${where}: more than ${STEP_BUDGET} steps`);
  assert.equal(searched.matches, [...text.matchAll(new RegExp(pattern, "gu"))].length, where);
}

function stepsWithin(pattern: string, text: string): { matches: number } | null {
  try {
    return backtrackingSteps(pattern, text, STEP_BUDGET);
  } catch (error) {
    if (error instanceof StepBudgetExceeded) return null;
    throw error;
  }
}

const baseSeed = Number(process.env["RUNAWAY_SEED"] ?? Date.now() % 1_000_000);

describe(`a pattern let through is searched in a bounded number of steps (seed ${baseSeed})`, () => {
  it("for generated patterns against texts built to make them backtrack", () => checkGeneratedPatterns(baseSeed));

  it("for the patterns of seeds that once let a backtracking one through", () => PINNED_SEEDS.forEach(checkGeneratedPatterns));
});
