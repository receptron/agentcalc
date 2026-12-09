// A numeric aggregate reading a call's table skips its blank elements (blankElement.ts), as COUNT does and as
// it skips a range's blank cells: Excel's MAX, MIN and AVERAGE use only the numbers in an array, and its
// recorded COUNT(SORT(A1:A3)) is 2 with A2 empty. COUNTA still counts one. The generated check: over sheets of
// blanks, empty text, numbers, text, logicals and an error, each aggregate over a producer answers as over the
// references its elements stand for. Rerun with BLANK_ELEMENT_AGGREGATE_SEED=<seed>.

import { describe, it } from "node:test";
import { assertPairsAgree, generatedSheet, itAnswersOnFixedSheet, producers, type Producer, type ReadingPair } from "./blankElementTextCases.ts";
import { seededRandom } from "./seededRandom.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("a numeric aggregate over a call's blank elements", () => {
  const cases: [string, unknown[]][] = [
    ["=AVERAGE(INDEX(EXPAND({1;2},3,1,),3))", [DIV_ZERO_ERROR]],
    ["=MAX(INDEX(EXPAND({-1;-2},3,1,),3),-5)", [-5]],
    ["=MIN(INDEX(EXPAND({1;2},3,1,),3),5)", [5]],
    ["=AVERAGE(SORT(A1:A3))", [2]],
    ["=MAX(EXPAND({-1;-2},3,1,))", [-1]],
    ["=MIN(EXPAND({1;2},3,1,))", [1]],
    ["=PRODUCT(EXPAND({2;3},3,1,))", [6]],
    ["=MEDIAN(SORT(A1:A3))", [2]],
    ["=LARGE(SORT(A1:A3),3)", [NUM_ERROR]],
    ["=AVERAGE(IFERROR(INDEX(EXPAND({1;2},3,1,),3),9))", [DIV_ZERO_ERROR]],
    ["=COUNT(SORT(A1:A3))", [2]],
    ["=COUNTA(SORT(A1:A3))", [3]],
    ["=SUM(SORT(A1:A3))", [4]],
    ["=SORT(A1:A3)", [1, 3, 0]],
    ["=NPV(0.1,INDEX(A1:A3,{1;2;3}))=NPV(0.1,A1:A3)", [true]],
    ["=IRR(INDEX(EXPAND({-100;110},3,1,),{1;3;2}))=IRR({-100;110})", [true]],
  ];
  itAnswersOnFixedSheet(cases);
});

const AGGREGATES: readonly ((list: string) => string)[] = [
  (list) => `AVERAGE(${list})`,
  (list) => `MAX(${list})`,
  (list) => `MIN(${list})`,
  (list) => `PRODUCT(${list})`,
  (list) => `MEDIAN(${list})`,
  (list) => `STDEV(${list})`,
  (list) => `VAR.P(${list})`,
  (list) => `SUM(${list})`,
  (list) => `COUNT(${list})`,
  (list) => `MAX(${list},-7)`,
  (list) => `AVERAGE(4,${list})`,
];

/** Each aggregate over the producer, beside the aggregate over the references its elements stand for. */
const aggregatePairs = ({ call, elements }: Producer): ReadingPair[] =>
  AGGREGATES.map((aggregate) => ({ viaProducer: `=${aggregate(call)}`, spill: 1, viaElements: [`=${aggregate(elements.join(","))}`] }));

const SHEETS = 6;
const seed = Number(process.env["BLANK_ELEMENT_AGGREGATE_SEED"] ?? Date.now() % 1_000_000);

describe(`numeric aggregates over producers on generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each aggregate over a producer answers as over the cells its elements stand for`, () => {
      assertPairsAgree(sheet, producers(sheet, random).flatMap(aggregatePairs));
    });
  });
});
