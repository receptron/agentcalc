// Each bracket's partner and each token's enclosing `(`, answered from a memo of earlier scans, against the plain scan
// from the bracket or token itself; and how far a scan reads once the memo holds an answer.
// Rerun the generated part with BRACKET_PARTNERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { partnerScan, REMEMBERED_SPAN, scannedEnclosing, scannedPartner } from "../../src/engine/bracketPartners.ts";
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

  it("remembers a far pair both ways and answers -1 for a remembered partner a slice leaves out", () => {
    const tokens = tokensOf(`(${Array.from({ length: REMEMBERED_SPAN }, () => "A1").join("+")})`);
    const close = tokens.length - 1;
    const known = new Map<number, number>();
    assert.equal(scannedPartner(tokens, 0, known, 0), close);
    assert.deepEqual([known.get(0), known.get(close)], [close, 0]);
    assert.equal(scannedPartner(tokens.slice(0, close), 0, known, 0), -1);
    const cut = 2;
    assert.equal(scannedPartner(tokens.slice(cut), close - cut, known, cut), -1);
  });

  it("leaves a near pair out of the memo", () => {
    const known = new Map<number, number>();
    assert.equal(scannedPartner(tokensOf("((A1))"), 0, known, 0), 4);
    assert.equal(known.size, 0);
  });

  it(`gives the partner the plain scan finds, whatever was looked up before (BRACKET_PARTNERS_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const known = new Map<number, number>();
      shuffled(random, tokens.length * 2).forEach(() => {
        const { slice, base } = sliceOf(random, tokens);
        const at = Math.floor(random() * slice.length);
        const where = `${textOf(slice)} at ${at} (base ${base}) of ${textOf(tokens)}`;
        assert.equal(scannedPartner(slice, at, known, base), plainPartner(slice, at), where);
        assert.equal(partnerScan(slice, at), plainPartner(slice, at), where);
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

  it("stops a scan back at a sibling whose `(` an earlier scan found", () => {
    const tokens = tokensOf(`SUM(${"1+".repeat(REMEMBERED_SPAN * 4)}(A1):B2,(A1):B2)`);
    const second = tokens.length - 6;
    const first = second - 6;
    const reads = { count: 0 };
    const counted = new Proxy(tokens, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && /^\d+$/.test(key)) reads.count += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const readsFor = (known: Map<number, number>): number => {
      reads.count = 0;
      assert.equal(scannedEnclosing(counted, second, known), 1);
      return reads.count;
    };
    const cold = readsFor(new Map());
    const warmed = new Map<number, number>();
    assert.equal(scannedEnclosing(counted, first, warmed), 1);
    const warm = readsFor(warmed);
    assert.ok(warm * REMEMBERED_SPAN < cold, `${warm} tokens read after the sibling, ${cold} before`);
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
