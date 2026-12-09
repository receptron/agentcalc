// A blank array element (blankElement.ts) handed to a LAMBDA, by a call or by MAP, BYROW, BYCOL, SCAN,
// REDUCE or MAKEARRAY, is passed on as it is, as LET passes one on. The generated check: over sheets of
// blanks, empty text, numbers, text, logicals and an error, each reader inside a LAMBDA over a producer,
// or over what the LAMBDA answers, answers as the same reader over each reference the producer's elements
// stand for. Rerun with BLANK_ELEMENT_LAMBDA_SEED=<seed>.

import { describe, it } from "node:test";
import { assertPairsAgree, generatedSheet, itAnswersOnFixedSheet, producers, readingPairs, type PassingOn } from "./blankElementTextCases.ts";
import { LAMBDA_FORMS, lambdaPairs, reducePairs } from "./blankElementLambdaCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("a blank element handed to a LAMBDA", () => {
  const cases: [string, unknown[]][] = [
    ['=MAP(SORT(A1:A3),LAMBDA(x,x&"y"))', ["1y", "3y", "y"]],
    ["=MAP(SORT(A1:A3),LAMBDA(x,ISBLANK(x)))", [false, false, true]],
    ["=MAP(SORT(A1:A3),ISBLANK)", [false, false, true]],
    ['=MAP(SORT(A1:A3),{1;2;3},IFERROR)&"y"', ["1y", "3y", "y"]],
    ["=BYROW(EXPAND({1;2},3,1,),LAMBDA(r,COUNT(r)))", [1, 1, 0]],
    ['=REDUCE("",EXPAND({1;2},3,1,),LAMBDA(a,b,a&b&"|"))', ["1|2||"]],
    ['=SCAN("",EXPAND({1;2},3,1,),LAMBDA(a,b,a&b&"|"))', ["1|", "1|2|", "1|2||"]],
    ['=MAKEARRAY(2,1,LAMBDA(r,c,INDEX(A1:A3,{2})))&"y"', ["y", "y"]],
    ["=LAMBDA(x,ISBLANK(x))(INDEX(SORT(A1:A3),3))", [true]],
    ["=LET(f,LAMBDA(x,ISBLANK(x)),f(SORT(A1:A3)))", [false, false, true]],
    ["=ISBLANK((INDEX(SORT(A1:A3),3)))", [true]],
    ["=COUNT((EXPAND({1;2},3,1,)))", [2]],
    ["=MAP(SORT(A1:A3),LAMBDA(x,x))", [1, 3, 0]],
    ["=(INDEX(SORT(A1:A3),3))", [0]],
    ["=MAP(A1:A3,LAMBDA(x,ISBLANK(x)))", [false, true, false]],
  ];
  itAnswersOnFixedSheet(cases);
});

// A LAMBDA called where it is written puts each argument in brackets.
const BRACKETED: PassingOn = (x) => `((${x}))`;

const SHEETS = 4;
const seed = Number(process.env["BLANK_ELEMENT_LAMBDA_SEED"] ?? Date.now() % 1_000_000);

describe(`blank elements handed to a LAMBDA over generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each reader through a LAMBDA answers as over each element's reference`, () => {
      const form = pick(random, LAMBDA_FORMS);
      const pairs = producers(sheet, random).flatMap((producer) =>
        lambdaPairs(producer, form).concat(reducePairs(producer), readingPairs(producer, BRACKETED)),
      );
      assertPairsAgree(sheet, pairs);
    });
  });
});
