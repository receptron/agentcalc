// Each bracket's partner and each token's enclosing `(`, read in one scan, against a scan from the bracket itself.
// Rerun the generated part with BRACKET_PARTNERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bracketPartners, enclosingOpens } from "../../src/engine/bracketPartners.ts";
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
function scannedPartner(tokens: readonly FormulaToken[], from: number): number {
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
function scannedEnclosing(tokens: readonly FormulaToken[], at: number): number {
  const depth = { value: 0 };
  for (let index = at - 1; index >= 0; index -= 1) {
    if (isOther(tokens[index], ")")) depth.value += 1;
    if (isOther(tokens[index], "(")) depth.value -= 1;
    if (depth.value < 0) return index;
  }
  return -1;
}

const generatedBody = (random: Random): string => Array.from({ length: Math.floor(random() * MOST_PIECES) }, () => pick(random, PIECES)).join("");

describe("bracketPartners", () => {
  it("pairs round and curly brackets apart, both ways", () => {
    assert.deepEqual([...bracketPartners(tokensOf("({)}"))], [2, 3, 0, 1]);
    assert.deepEqual([...bracketPartners(tokensOf("(A1):B2"))], [2, -1, 0, -1, -1]);
  });

  it("leaves an unpaired bracket and every other token without a partner", () => {
    assert.deepEqual([...bracketPartners(tokensOf(")(A1"))], [-1, -1, -1]);
    assert.deepEqual([...bracketPartners(tokensOf("((A1)"))], [-1, 3, -1, 1]);
    assert.deepEqual([...bracketPartners([])], []);
  });

  it("does not pair a bracket inside text", () => {
    assert.deepEqual([...bracketPartners(tokensOf('"("&")"'))], [-1, -1, -1]);
  });

  it(`gives the partner a scan from each bracket finds (BRACKET_PARTNERS_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const partners = bracketPartners(tokens);
      tokens.forEach((_, index) => assert.equal(partners[index], scannedPartner(tokens, index), `${tokens.map((token) => token.text).join("")} at ${index}`));
    });
  });
});

describe("enclosingOpens", () => {
  it("gives the `(` holding each token, -1 at the top", () => {
    assert.deepEqual(enclosingOpens(tokensOf("SUM((A1),B2)")), [-1, -1, 1, 2, 2, 1, 1, 1]);
    assert.deepEqual(enclosingOpens(tokensOf(")A1")), [-1, -1]);
    assert.deepEqual(enclosingOpens([]), []);
  });

  it(`gives the \`(\` a scan back from each token finds (BRACKET_PARTNERS_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const tokens = tokensOf(generatedBody(random));
      const enclosing = enclosingOpens(tokens);
      tokens.forEach((_, index) =>
        assert.equal(enclosing[index], scannedEnclosing(tokens, index), `${tokens.map((token) => token.text).join("")} at ${index}`),
      );
    });
  });
});
