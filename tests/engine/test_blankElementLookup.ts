// A blank array element (blankElement.ts) in an array a lookup searches, or in a criteria range a call
// answers, is a blank cell there; as XLOOKUP's or XMATCH's lookup value it is a blank one. The generated
// check: over sheets of blanks, empty text, numbers, text, logicals and an error, each lookup and criteria
// function over a producer answers as over a range holding the cells the producer's elements stand for.
// Rerun with BLANK_ELEMENT_LOOKUP_SEED=<seed>.

import { describe, it } from "node:test";
import { assertPairsAgree, generatedSheet, itAnswersOnFixedSheet, producers } from "./blankElementTextCases.ts";
import { blankValuePairs, lookupPairs, withElementCopies } from "./blankElementLookupCases.ts";
import { seededRandom } from "./seededRandom.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("a blank element searched by a lookup or a criteria", () => {
  const cases: [string, unknown[]][] = [
    ["=MATCH(0,EXPAND({1;2},3,1,),0)", [NA_ERROR]],
    ['=MATCH("",EXPAND({1;2},3,1,),0)', [NA_ERROR]],
    ["=XLOOKUP(0,EXPAND({1;2},3,1,),{7;8;9})", [NA_ERROR]],
    ["=XMATCH(INDEX(EXPAND({1;2},3,1,),3),EXPAND({1;2},3,1,))", [3]],
    ["=VLOOKUP(0,SORT(A1:A3),1,FALSE)", [NA_ERROR]],
    ["=HLOOKUP(0,EXPAND({1,2},1,3,),1,FALSE)", [NA_ERROR]],
    ["=LOOKUP(5,SORT(A1:A3))", [3]],
    ["=MATCH(5,SORT(A1:A3))", [2]],
    ['=COUNTIF(EXPAND({1;2},3,1,),"")', [1]],
    ['=COUNTIF(EXPAND({1;2},3,1,),"<>")', [2]],
    ["=COUNTIF(EXPAND({1;2},3,1,),0)", [0]],
    ['=SUMIF(EXPAND({1;2},3,1,),"",{1;2;3})', [3]],
    ["=XLOOKUP(INDEX(EXPAND({1;2},3,1,),3),A1:A3,D1:D3)", [2]],
    ["=XMATCH(INDEX(SORT(A1:A3),3),A1:A3)", [2]],
    ["=MATCH(INDEX(EXPAND({1;2},3,1,),3),{0;1},0)", [1]],
    ["=MATCH(1,EXPAND({1;2},3,1,),0)", [1]],
    ["=XLOOKUP(3,{1;2;3},EXPAND({1;2},3,1,))", [0]],
    ['=VLOOKUP("*",EXPAND({1;2},3,1,),1,FALSE)', [NA_ERROR]],
    ['=HLOOKUP("*",EXPAND({1,2},1,3,),1,FALSE)', [NA_ERROR]],
    ['=VLOOKUP(2,HSTACK({1;2},EXPAND({5},2,1,)),2,FALSE)&"|"', ["|"]],
  ];
  itAnswersOnFixedSheet(cases);
});

const ERROR_CELL = "=NA()";
const SHEETS = 4;
const seed = Number(process.env["BLANK_ELEMENT_LOOKUP_SEED"] ?? Date.now() % 1_000_000);

describe(`lookups over blank elements on generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each lookup over a producer answers as over the cells its elements stand for`, () => {
      producers(sheet, random).forEach((producer) => {
        const copied = withElementCopies(sheet, producer);
        // An error among the elements makes a one-element array the error itself, unlike a range of its cell.
        if (copied.copies?.includes(ERROR_CELL) === true) return;
        assertPairsAgree(copied, lookupPairs(producer, random).concat(blankValuePairs(producer)));
      });
    });
  });
});
