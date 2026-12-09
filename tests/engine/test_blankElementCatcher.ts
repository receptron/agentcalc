// IFERROR or IFNA of a blank array element (blankElement.ts) chooses its first argument, as IF chooses one,
// so an aggregate reads it as the element written in the call's place. The generated check: over sheets of
// blanks, empty text, numbers, text, logicals and an error, each aggregate over a catcher of a producer
// answering one blank element answers as the aggregate over the producer. Rerun with
// BLANK_ELEMENT_CATCHER_SEED=<seed>.

import { describe, it } from "node:test";
import { assertPairsAgree, generatedSheet, itAnswersOnFixedSheet, type GeneratedSheet, type PassingOn, type ReadingPair } from "./blankElementTextCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("an aggregate over IFERROR or IFNA of a blank element", () => {
  const cases: [string, unknown[]][] = [
    ["=COUNT(IFERROR(INDEX(EXPAND({1;2},3,1,),3),1))", [0]],
    ["=COUNT(IFNA(INDEX(EXPAND({1;2},3,1,),3),1))", [0]],
    ["=AND(IFERROR(INDEX(EXPAND({1;2},3,1,),3),1))", [VALUE_ERROR]],
    ["=COUNTA(IFERROR(INDEX(EXPAND({1;2},3,1,),3),1))", [1]],
    ["=COUNT(IFERROR(INDEX(EXPAND({1;2},3,1,),3),1),5)", [1]],
    ["=COUNT(IF(TRUE,IFERROR(INDEX(EXPAND({1;2},3,1,),3),1)))", [0]],
    ["=COUNT(IFERROR(INDEX(SORT(A1:A3),3),1))", [0]],
    ["=COUNT(IFERROR(TRUE,1))", [1]],
    ["=COUNT(IFERROR(INDEX(EXPAND({1;2},3,1,),2),1))", [1]],
    ["=COUNT(IFERROR(NA(),1))", [1]],
    ["=IFERROR(INDEX(EXPAND({1;2},3,1,),3),1)", [0]],
    ['=IFERROR(INDEX(EXPAND({1;2},3,1,),3),1)&"x"', ["x"]],
  ];
  itAnswersOnFixedSheet(cases);
});

const CATCHERS: readonly PassingOn[] = [(x) => `IFERROR(${x},1)`, (x) => `IFNA(${x},1)`, (x) => `IF(TRUE,IFERROR(${x},1))`, (x) => `IFERROR(IFNA(${x},2),1)`];

const AGGREGATES: readonly ((list: string) => string)[] = [
  (list) => `COUNT(${list})`,
  (list) => `COUNTA(${list})`,
  (list) => `SUM(${list})`,
  (list) => `AVERAGE(${list})`,
  (list) => `MAX(${list})`,
  (list) => `MIN(${list})`,
  (list) => `PRODUCT(${list})`,
  (list) => `AND(${list})`,
  (list) => `OR(${list})`,
  (list) => `COUNT(${list},1)`,
  (list) => `SUM(2,${list})`,
];

/** Calls answering one blank element over `sheet`: EXPAND's empty pad, and the sheet's blank cells read through INDEX. */
const blankProducers = (sheet: GeneratedSheet): string[] =>
  sheet.cells
    .flatMap((written, row) => (written === "" ? [`INDEX(A1:A5,{${row + 1}})`, `INDEX(SORT(A${row + 1}:A${row + 1}),1)`] : []))
    .concat("INDEX(EXPAND({1;2},3,1,),3)");

const catcherPairs = (sheet: GeneratedSheet, random: Random): ReadingPair[] =>
  blankProducers(sheet).flatMap((producer) => {
    const catcher = pick(random, CATCHERS);
    return AGGREGATES.map((aggregate) => ({ viaProducer: `=${aggregate(catcher(producer))}`, spill: 1, viaElements: [`=${aggregate(producer)}`] }));
  });

const SHEETS = 4;
const seed = Number(process.env["BLANK_ELEMENT_CATCHER_SEED"] ?? Date.now() % 1_000_000);

describe(`aggregates over a catcher of a blank element on generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each aggregate reads the catcher as the element written in its place`, () => {
      assertPairsAgree(sheet, catcherPairs(sheet, random));
    });
  });
});
