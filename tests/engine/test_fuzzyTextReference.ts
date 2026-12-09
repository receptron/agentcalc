// FUZZYSCORE and FUZZYLOOKUP against rapidfuzz itself, over the texts tests/tools/generate_fuzzy_reference.py
// drew (Latin in both cases, Japanese, and 𠮷 outside the BMP): every score to 1e-12, every lookup's choice
// exactly, #N/A where rapidfuzz finds none at the cutoff.

import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

interface PairCase {
  kind: "pair";
  a: string;
  b: string;
  method: string;
  matchCase: boolean;
  score: number;
}

interface LookupCase {
  kind: "lookup";
  query: string;
  choices: string[];
  method: string;
  matchCase: boolean;
  threshold: number;
  index: number | null;
}

type FuzzyCase = PairCase | LookupCase;

const SCORE_TOLERANCE = 1e-12;

const hasSettings = (value: object): boolean =>
  "method" in value && typeof value.method === "string" && "matchCase" in value && typeof value.matchCase === "boolean";

const isPairCase = (value: object): value is PairCase =>
  "kind" in value &&
  value.kind === "pair" &&
  "a" in value &&
  typeof value.a === "string" &&
  "b" in value &&
  typeof value.b === "string" &&
  "score" in value &&
  typeof value.score === "number";

const isLookupCase = (value: object): value is LookupCase =>
  "kind" in value &&
  value.kind === "lookup" &&
  "query" in value &&
  typeof value.query === "string" &&
  "choices" in value &&
  Array.isArray(value.choices) &&
  value.choices.every((choice) => typeof choice === "string") &&
  "threshold" in value &&
  typeof value.threshold === "number" &&
  "index" in value &&
  (value.index === null || typeof value.index === "number");

const isFuzzyCase = (value: unknown): value is FuzzyCase =>
  typeof value === "object" && value !== null && hasSettings(value) && (isPairCase(value) || isLookupCase(value));

const reference = pandasReference("fuzzy-reference.json", isFuzzyCase);

const flags = (each: FuzzyCase): string => `"${each.method}",${String(each.matchCase).toUpperCase()}`;

/** A text as a formula's string literal, so a cell holding only spaces stays that text rather than reading as blank. */
const literal = (text: string): string => `"${text.replaceAll('"', '""')}"`;

const formulaOf = (each: FuzzyCase): string =>
  each.kind === "pair"
    ? `=FUZZYSCORE(A1,B1,${flags(each)})`
    : `=FUZZYLOOKUP(A1,B1:B${each.choices.length},C1:C${each.choices.length},${each.threshold},${flags(each)})`;

/** The sheet the case is written on, each text a formula answering it: the two texts side by side, or the
 *  query beside the choices down column B and each choice's 0-based index in column C, which the lookup returns. */
const sheetOf = (each: FuzzyCase): (string | number)[][] =>
  each.kind === "pair"
    ? [[`=${literal(each.a)}`, `=${literal(each.b)}`]]
    : each.choices.map((choice, row) => [row === 0 ? `=${literal(each.query)}` : "", `=${literal(choice)}`, row]);

function check(each: FuzzyCase): void {
  const [answer] = spilledBeside(formulaOf(each), sheetOf(each)).flat();
  if (each.kind === "pair") {
    assert.ok(typeof answer === "number" && Math.abs(answer - each.score) <= SCORE_TOLERANCE, `${String(answer)} against ${each.score}`);
    return;
  }
  assert.deepEqual(answer, each.index ?? "#N/A");
}

describeReference("FUZZYSCORE and FUZZYLOOKUP against rapidfuzz", reference, (each) => `${formulaOf(each)} over ${JSON.stringify(sheetOf(each))}`, check);
