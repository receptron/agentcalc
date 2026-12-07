// A blank array element (blankElement.ts) chosen by IF, IFS, CHOOSE, SWITCH, IFERROR or IFNA, or held and
// answered by LET, is passed on as it is, as a chosen blank cell stays blank. The generated check: over
// sheets of blanks, empty text, numbers, text, logicals and an error, every reader answers alike for a
// chooser of a producer and for the same chooser of each reference the producer's elements stand for.
// Rerun with BLANK_ELEMENT_PASS_ON_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answeredPairs, answersOn, generatedSheet, producers, readingPairs, type GeneratedSheet, type PassingOn } from "./blankElementTextCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const FIXED: GeneratedSheet = { cells: [1, "", 3, "", "a"], keys: [1, 2, 3, 4, 5] };

describe("a blank element passed on by a choosing function or LET", () => {
  const cases: [string, unknown[]][] = [
    ['=IF(TRUE,INDEX(A1:A3,{2}))&"x"', ["x"]],
    ['=IF(FALSE,1,INDEX(A1:A3,{2}))&"x"', ["x"]],
    ['=IFS(FALSE,1,TRUE,INDEX(A1:A3,{2}))&"x"', ["x"]],
    ['=CHOOSE(1,INDEX(A1:A3,{2}))&"x"', ["x"]],
    ['=SWITCH(1,1,INDEX(A1:A3,{2}))&"x"', ["x"]],
    ['=IFERROR(INDEX(A1:A3,{2}),1)&"x"', ["x"]],
    ['=IFNA(INDEX(A1:A3,{2}),1)&"x"', ["x"]],
    ['=LET(v,INDEX(A1:A3,{2}),v&"x")', ["x"]],
    ['=LET(v,INDEX(A1:A3,{2}),v)&"x"', ["x"]],
    ["=ISBLANK(IF(TRUE,INDEX(SORT(A1:A3),3)))", [true]],
    ['=IFERROR(SORT(A1:A3),1)&"x"', ["1x", "3x", "x"]],
    ["=ISBLANK(IFNA(SORT(A1:A3),1))", [false, false, true]],
    ['=LET(v,SORT(A1:A3),v&"x")', ["1x", "3x", "x"]],
    ["=COUNT(LET(v,EXPAND({1;2},3,1,),v))", [2]],
    ["=IF(TRUE,INDEX(A1:A3,{2}))+1", [1]],
    ["=IFERROR(SORT(A1:A3),1)", [1, 3, 0]],
    ["=LET(v,INDEX(A1:A3,{2}),v)", [0]],
  ];
  const answers = answersOn(
    FIXED,
    cases.map(([formula, expected]) => ({ formula, spill: expected.length })),
  );
  cases.forEach(([formula, expected], at) => it(formula, () => assert.deepEqual(answers[at], expected)));
});

// Choosers answering the argument they choose, which an aggregate reads as if written in their place.
const CHOOSERS: readonly PassingOn[] = [
  (x) => `IF(TRUE,${x})`,
  (x) => `IF(FALSE,1,${x})`,
  (x) => `IFS(FALSE,1,TRUE,${x})`,
  (x) => `CHOOSE(2,1,${x})`,
  (x) => `SWITCH(2,1,0,2,${x})`,
  (x) => `SWITCH(9,1,0,${x})`,
  (x) => `LET(v,${x},v)`,
  (x) => `LET(v,${x},w,v,w)`,
  (x) => `LET(v,IF(TRUE,${x}),v)`,
];

// IFERROR and IFNA answer their first argument's value: a logical or text given to COUNT or SUM that way is
// read as one given directly, not as in an array, so those two readers are left out for them.
const CATCHERS: readonly PassingOn[] = [(x) => `IFERROR(${x},1)`, (x) => `IFNA(${x},1)`, (x) => `IF(TRUE,IFERROR(${x},1))`];
const READS_LOGICAL_AS_GIVEN = /^=(?:COUNT|SUM)\(/;

const SHEETS = 4;
const seed = Number(process.env.BLANK_ELEMENT_PASS_ON_SEED ?? Date.now() % 1_000_000);

describe(`blank elements passed on over generated sheets (seed ${seed})`, () => {
  const random = seededRandom(seed);
  Array.from({ length: SHEETS }, () => generatedSheet(random)).forEach((sheet, index) => {
    it(`sheet ${index}: each reader answers for a chooser of a producer as for the chooser of each element`, () => {
      const [chooser, catcher] = [pick(random, CHOOSERS), pick(random, CATCHERS)];
      const pairs = producers(sheet, random).flatMap((producer) => [
        ...readingPairs(producer, chooser),
        ...readingPairs(producer, catcher).filter(({ viaProducer }) => !READS_LOGICAL_AS_GIVEN.test(viaProducer)),
      ]);
      answeredPairs(sheet, pairs).forEach(({ formula, written, viaProducer, viaElements }) => {
        assert.deepEqual(viaProducer, viaElements, `${formula} vs ${written.join(" ")} beside ${JSON.stringify(sheet)}`);
      });
    });
  });
});
