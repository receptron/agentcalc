// Each bracket's partner and each token's enclosing `(`, found by scans that step over what earlier scans read, against
// the plain scan from the bracket or token itself.
// Rerun the generated part with BRACKET_PARTNERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scannedEnclosing, scannedPartner } from "../../src/engine/bracketPartners.ts";
import { formulaTokens, isOther, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["BRACKET_PARTNERS_SEED"] ?? Date.now() % 100000);
const TRIALS = 500;
const MOST_PIECES = 30;
const PIECES = ["(", ")", "{", "}", "A1", ":", ",", " ", "SUM(", "1", '"(t)"', "+"];
const PAIRS: Readonly<Record<string, string>> = { "(": ")", "{": "}", ")": "(", "}": "{" };

const tokensOf = (body: string): FormulaToken[] => formulaTokens(body, SPREADSHEET_ERRORS);

/** The partner of the bracket at `from` by a scan counting only its own kind, toward its partner; -1 for none. */
function plainPartner(tokens: readonly FormulaToken[], from: number): number {
  const bracket = tokens[from];
  const partner = bracket?.kind === "other" ? PAIRS[bracket.text] : undefined;
  if (bracket === undefined || partner === undefined) return -1;
  const step = bracket.text === "(" || bracket.text === "{" ? 1 : -1;
  const depth = { value: 0 };
  for (let index = from; index >= 0 && index < tokens.length; index += step) {
    if (isOther(tokens[index], bracket.text)) depth.value += 1;
    if (isOther(tokens[index], partner)) depth.value -= 1;
    if (depth.value === 0) return index;
  }
  return -1;
}

/** The nearest `(` before `at` that no `)` between closes, by a scan back from `at`; -1 for none. */
function plainEnclosing(tokens: readonly FormulaToken[], at: number): number {
  const depth = { value: 0 };
  for (let index = at - 1; index >= 0; index -= 1) {
    if (isOther(tokens[index], ")")) depth.value += 1;
    if (isOther(tokens[index], "(")) depth.value -= 1;
    if (depth.value < 0) return index;
  }
  return -1;
}

const generatedBody = (random: Random): string => Array.from({ length: Math.floor(random() * MOST_PIECES) }, () => pick(random, PIECES)).join("");

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** The token indices in a shuffled order, so later lookups step over what earlier ones read in every arrangement. */
const shuffled = (random: Random, length: number): number[] =>
  Array.from({ length }, (_, index) => ({ index, key: random() }))
    .toSorted((left, right) => left.key - right.key)
    .map(({ index }) => index);

/** A slice of `tokens`, with where it starts: the whole array, or a stretch of it a reader cut out. */
function sliceOf(random: Random, tokens: readonly FormulaToken[]): { slice: readonly FormulaToken[]; base: number } {
  const base = Math.floor(random() * (tokens.length + 1));
  const end = base + Math.floor(random() * (tokens.length - base + 1));
  return random() < 0.5 ? { slice: tokens, base: 0 } : { slice: tokens.slice(base, end), base };
}

describe("scannedPartner", () => {
  const partnersOf = (body: string): number[] => {
    const tokens = tokensOf(body);
    const known = new Map<number, number>();
    return tokens.map((_, index) => scannedPartner(tokens, index, known, 0));
  };

  it("pairs round and curly brackets apart, both ways", () => {
    assert.deepEqual(partnersOf("({)}"), [2, 3, 0, 1]);
    assert.deepEqual(partnersOf("(A1):B2"), [2, -1, 0, -1, -1]);
  });

  it("leaves an unpaired bracket and every other token without a partner", () => {
    assert.deepEqual(partnersOf(")(A1"), [-1, -1, -1]);
    assert.deepEqual(partnersOf("((A1)"), [-1, 3, -1, 1]);
    assert.deepEqual(partnersOf(""), []);
    assert.deepEqual(partnersOf('"("&")"'), [-1, -1, -1]);
  });

  it("answers -1 for a partner a slice leaves out, though an earlier lookup found it", () => {
    const tokens = tokensOf("((A1))");
    const known = new Map<number, number>();
    assert.equal(scannedPartner(tokens, 0, known, 0), 4);
    assert.equal(scannedPartner(tokens.slice(0, 4), 0, known, 0), -1);
    assert.equal(scannedPartner(tokens.slice(1, 4), 0, known, 1), 2);
  });

  it(`gives the partner the plain scan finds, whatever was looked up before (BRACKET_PARTNERS_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const known = new Map<number, number>();
      shuffled(random, tokens.length * 2).forEach(() => {
        const { slice, base } = sliceOf(random, tokens);
        const at = Math.floor(random() * slice.length);
        assert.equal(scannedPartner(slice, at, known, base), plainPartner(slice, at), `${textOf(slice)} at ${at} (base ${base}) of ${textOf(tokens)}`);
      });
    });
  });
});

describe("scannedEnclosing", () => {
  it("gives the `(` holding each token, -1 at the top", () => {
    const enclosingOf = (body: string): number[] => {
      const tokens = tokensOf(body);
      const known = new Map<number, number>();
      return tokens.map((_, index) => scannedEnclosing(tokens, index, known));
    };
    assert.deepEqual(enclosingOf("SUM((A1),B2)"), [-1, -1, 1, 2, 2, 1, 1, 1]);
    assert.deepEqual(enclosingOf(")A1"), [-1, -1]);
    assert.deepEqual(enclosingOf(""), []);
  });

  it(`gives the \`(\` the plain scan back finds, whatever was looked up before (BRACKET_PARTNERS_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const known = new Map<number, number>();
      shuffled(random, tokens.length).forEach((index) =>
        assert.equal(scannedEnclosing(tokens, index, known), plainEnclosing(tokens, index), `${textOf(tokens)} at ${index}`),
      );
    });
  });
});
