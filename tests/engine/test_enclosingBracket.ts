// Each token's enclosing `(`, answered from a memo of earlier scans, against the plain scan back from the token; and how
// far a scan reads once the memo holds an answer.
// Rerun the generated part with ENCLOSING_BRACKET_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enclosingMemo, scannedEnclosing, type EnclosingMemo } from "../../src/engine/enclosingBracket.ts";
import { formulaTokens, isOther, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["ENCLOSING_BRACKET_SEED"] ?? Date.now() % 100000);
const TRIALS = 500;
const MOST_PIECES = 30;
const PIECES = ["(", ")", "{", "}", "A1", ":", ",", " ", "SUM(", "1", '"(t)"', "+"];

const tokensOf = (body: string): FormulaToken[] => formulaTokens(body, SPREADSHEET_ERRORS);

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

/** `answers`, counting each `get` in `lookups`. */
function countingGets(answers: Map<number, number>, lookups: { count: number }): Map<number, number> {
  return new Proxy(answers, {
    get: (target, key) => {
      if (key === "get") lookups.count += 1;
      const member: unknown = Reflect.get(target, key, target);
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
}

/** `positions`, counting each indexed read in `reads`. */
function countingReads(positions: number[], reads: { count: number }): number[] {
  return new Proxy(positions, {
    get: (target, key, receiver) => {
      if (typeof key === "string" && /^\d+$/.test(key)) reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

describe("scannedEnclosing", () => {
  it("gives the `(` holding each token, -1 at the top", () => {
    const enclosingOf = (body: string): number[] => {
      const tokens = tokensOf(body);
      const known = enclosingMemo();
      return tokens.map((_, index) => scannedEnclosing(tokens, index, known));
    };
    assert.deepEqual(enclosingOf("SUM((A1),B2)"), [-1, -1, 1, 2, 2, 1, 1, 1]);
    assert.deepEqual(enclosingOf(")A1"), [-1, -1]);
    assert.deepEqual(enclosingOf(""), []);
  });

  it("stops a scan back at a sibling whose `(` an earlier scan found", () => {
    const tokens = tokensOf(`SUM(${"1+".repeat(64)}(A1):B2,(A1):B2)`);
    const second = tokens.length - 6;
    const first = second - 6;
    const reads = { count: 0 };
    const counted = new Proxy(tokens, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && /^\d+$/.test(key)) reads.count += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const readsFor = (known: EnclosingMemo): number => {
      reads.count = 0;
      assert.equal(scannedEnclosing(counted, second, known), 1);
      return reads.count;
    };
    const cold = readsFor(enclosingMemo());
    const warmed = enclosingMemo();
    assert.equal(scannedEnclosing(counted, first, warmed), 1);
    const warm = readsFor(warmed);
    assert.ok(warm * 8 < cold, `${warm} tokens read after the sibling, ${cold} before`);
  });

  it(`gives the \`(\` the plain scan back finds, whatever was looked up before (ENCLOSING_BRACKET_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const known = enclosingMemo();
      shuffled(random, tokens.length).forEach((index) =>
        assert.equal(scannedEnclosing(tokens, index, known), plainEnclosing(tokens, index), `${textOf(tokens)} at ${index}`),
      );
    });
  });
});

describe("scannedEnclosing: what a scan reads of its memo", () => {
  it("looks an answer up only at a token that has one", () => {
    const CHAIN = "A1:IF(1,A1,S!B1)";
    const bodies = [`SUM(${CHAIN})+SUM(${"1+".repeat(64)}1,${CHAIN})`, `SUM(${"1+".repeat(64)}1,${`SUM(${CHAIN}),`.repeat(8)}${CHAIN})`];
    bodies.forEach((body) => {
      const tokens = tokensOf(body);
      const chainStarts = tokens.flatMap((token, index) => (token.text === "A1" && isOther(tokens[index + 1], ":") ? [index] : []));
      const lookups = { count: 0 };
      const known: EnclosingMemo = { answers: countingGets(new Map(), lookups), positions: [] };
      chainStarts.forEach((at) => assert.equal(scannedEnclosing(tokens, at, known), plainEnclosing(tokens, at), `${body} at ${at}`));
      assert.ok(lookups.count <= chainStarts.length, `${lookups.count} lookups for ${chainStarts.length} scans of ${body}`);
    });
  });

  it("reads a bounded number of remembered positions a scan when the scans come left to right", () => {
    const CALLS = 512;
    const READS_PER_SCAN = 4;
    const EMPTY_GROUPS = 4000;
    const JUMPED_READS_PER_SCAN = 7;
    const CHAIN = "A1:IF(1,A1,S!B1)";
    // Separate calls never pass an answer; nested calls pass every earlier one inside a group, searched past once.
    const cases: readonly (readonly [string, number])[] = [
      [Array.from({ length: CALLS }, () => `SUM(${CHAIN})`).join("+"), READS_PER_SCAN],
      [`${"SUM(".repeat(CALLS)}1${`,${CHAIN})`.repeat(CALLS)}`, READS_PER_SCAN + Math.ceil(Math.log2(CALLS))],
      // A group passing one answer searches only the positions it jumped.
      [Array.from({ length: CALLS }, () => `SUM(SUM(${CHAIN}),${CHAIN})`).join("+"), JUMPED_READS_PER_SCAN],
      // Groups that pass no answer must not search again.
      [
        `${Array.from({ length: CALLS }, () => `SUM(${CHAIN})`).join("+")}+SUM(${"(1),".repeat(EMPTY_GROUPS)}SUM(${CHAIN}),${CHAIN})`,
        READS_PER_SCAN + Math.ceil(Math.log2(CALLS)),
      ],
    ];
    cases.forEach(([body, readsPerScan]) => {
      const tokens = tokensOf(body);
      const chainStarts = tokens.flatMap((token, index) => (token.text === "A1" && isOther(tokens[index + 1], ":") ? [index] : []));
      const reads = { count: 0 };
      const known: EnclosingMemo = { answers: new Map(), positions: countingReads([], reads) };
      chainStarts.forEach((at) => assert.equal(scannedEnclosing(tokens, at, known), plainEnclosing(tokens, at)));
      assert.ok(reads.count <= chainStarts.length * readsPerScan, `${reads.count} position reads for ${chainStarts.length} scans`);
    });
  });
});
