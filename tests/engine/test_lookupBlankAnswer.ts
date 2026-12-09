// A lookup answering a blank cell answers a blank element (blankElement.ts), so the answer reads as that cell
// does: "" joined as text and compared with "", 0 as a number, ISBLANK TRUE. The generated check: over sheets of
// blanks, empty text, numbers, text, logicals and an error, each reader over a lookup answers as over the cell
// it finds. Rerun with LOOKUP_BLANK_ANSWER_SEED=<seed>.

import { describe, it } from "node:test";
import {
  assertPairsAgree,
  generatedSheet,
  itAnswersOnFixedSheet,
  readingPairs,
  type GeneratedSheet,
  type Producer,
  type ReadingPair,
} from "./blankElementTextCases.ts";
import { seededRandom } from "./seededRandom.ts";

describe("a lookup finding a blank cell", () => {
  const cases: [string, unknown[]][] = [
    ['=VLOOKUP(3,A1:B5,2,FALSE)&"y"', ["y"]],
    ["=VLOOKUP(3,A1:B5,2,FALSE)", [0]],
    ['=VLOOKUP(3,A1:B5,2,FALSE)=""', [true]],
    ["=ISBLANK(VLOOKUP(3,A1:B5,2,FALSE))", [true]],
    ["=VLOOKUP(3,A1:B5,2,FALSE)+1", [1]],
    ['=VLOOKUP({3;1},A1:B5,2,FALSE)&"y"', ["y", "y"]],
    ['=HLOOKUP(1,A1:A5,2,FALSE)&"y"', ["y"]],
    ['=LOOKUP(4,D1:D5,A1:A5)&"y"', ["y"]],
    ['=XLOOKUP(2,{1;2;3;4;5},A1:A5)&"y"', ["y"]],
    ['=XLOOKUP(3,{1;2;3},EXPAND({1;2},3,1,))&"y"', ["y"]],
    ['=CONCAT(((XLOOKUP(2,D1:D5,A1:A5))),"y")', ["y"]],
    ['=TEXTJOIN("-",TRUE,(XLOOKUP(2,D1:D5,A1:A5)),"y")', ["y"]],
    ['=XLOOKUP(5,{1;2;3;4;5},A1:A5)&"y"', ["ay"]],
  ];
  itAnswersOnFixedSheet(cases);
});

const KEYS = [1, 2, 3, 4, 5];

/** The scalar lookups of the key `key` over `sheet` (F a copy of A), each beside the cell it finds. */
function lookups(sheet: GeneratedSheet, key: number): Producer[] {
  const row = sheet.keys.indexOf(key) + 1;
  const keyList = `{${sheet.keys.join(";")}}`;
  return [
    { call: `VLOOKUP(${key},D1:F5,3,FALSE)`, elements: [`F${row}`] },
    { call: `VLOOKUP(${key},SORT(D1:F5),3,FALSE)`, elements: [`F${row}`] },
    { call: `LOOKUP(2,1/(D1:D5=${key}),A1:A5)`, elements: [`A${row}`] },
    { call: `XLOOKUP(${key},D1:D5,A1:A5)`, elements: [`A${row}`] },
    { call: `XLOOKUP(${key},${keyList},A1:A5)`, elements: [`A${row}`] },
    { call: `XLOOKUP(${key},D1:D5*1,A1:A5)`, elements: [`A${row}`] },
    { call: `XLOOKUP(${key},D1:D5,INDEX(A1:A5,{1;2;3;4;5}))`, elements: [`A${row}`] },
  ];
}

// A numeric aggregate reads a lookup's answer as the value it calculates to, not as a cell (a found empty text
// is #VALUE! to SUM where the cell is skipped), so only the readers of one value are compared.
const isAggregate = ({ viaProducer }: ReadingPair): boolean => /^=(SUM|COUNT)\(/.test(viaProducer);

/** Each reader over the lookup, written as is and in brackets, beside the reader over the cell it finds. */
const lookupPairs = (lookup: Producer): ReadingPair[] =>
  [...readingPairs(lookup), ...readingPairs(lookup, (x) => `((${x}))`)].filter((pair) => !isAggregate(pair));

const SHEETS = 3;
const seed = Number(process.env["LOOKUP_BLANK_ANSWER_SEED"] ?? Date.now() % 1_000_000);

describe(`readers over a lookup's answer on generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((generated, index) => {
    const sheet = { ...generated, copies: generated.cells };
    it(`sheet ${index}: each reader over a lookup of each key answers as over the cell it finds`, () => {
      assertPairsAgree(sheet, KEYS.flatMap((key) => lookups(sheet, key)).flatMap(lookupPairs));
    });
  });
});
