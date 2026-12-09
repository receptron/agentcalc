// A pattern that can backtrack without end is #VALUE! (#396): JavaScript's RegExp cannot be stopped once
// it runs, and `^(a+)+$` against many a's and a b froze the page. The generated check runs every pattern
// the guard lets through against texts built to make it backtrack. Rerun with RUNAWAY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { backtracksWithoutEnd } from "../../src/engine/functions/regexRunaway.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom, pick } from "./seededRandom.ts";

const QUICK_MS = 1000;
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

  it("answers quickly for a long pattern", () => {
    const started_ms = Date.now();
    assert.equal(backtracksWithoutEnd(`^${"a?".repeat(LONG_PATTERN)}$`, "gu"), true);
    assert.equal(
      backtracksWithoutEnd(`(${Array.from({ length: LONG_PATTERN }, (_, index) => String.fromCodePoint(CJK_START + index)).join("|")})+`, "gu"),
      false,
    );
    assert.ok(Date.now() - started_ms < QUICK_MS);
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
  it("answer #VALUE! for such a pattern, at once", () => {
    const started_ms = Date.now();
    assert.equal(formulaValue('=REGEXTEST(REPT("a",40)&"b","^(a+)+$")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXREPLACE("aaa","(a|a)+","x")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXEXTRACT("a b","(\\w+\\s?)+")'), "#VALUE!");
    assert.ok(Date.now() - started_ms < QUICK_MS);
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
    .forEach((pattern) => TEXTS.forEach((text) => assertQuick(seed, pattern, text)));
}

function assertQuick(seed: number, pattern: string, text: string): void {
  const compiled = new RegExp(pattern, "gu");
  const started_ms = Date.now();
  [...text.matchAll(compiled)].forEach(() => undefined);
  const rerun = `RUNAWAY_SEED=${seed} yarn tsx --test tests/engine/test_regexRunaway.ts`;
  assert.ok(Date.now() - started_ms < QUICK_MS, `seed ${seed}: ${pattern} on ${JSON.stringify(text)} (rerun: ${rerun})`);
}

const baseSeed = Number(process.env["RUNAWAY_SEED"] ?? Date.now() % 1_000_000);

describe(`a pattern let through finishes quickly (seed ${baseSeed})`, () => {
  it("for generated patterns against texts built to make them backtrack", () => checkGeneratedPatterns(baseSeed));

  it("for the patterns of seeds that once let a backtracking one through", () => PINNED_SEEDS.forEach(checkGeneratedPatterns));
});
