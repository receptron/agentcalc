// Operators and separators Excel's grammar refuses (`1**2`, `1,2`, `1;2`) are #ERROR!, as the engine's other
// parse failures are; they had reached JavaScript (`**` as its power) or come back as text (#660).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { operatorsAndSeparatorsInPlace } from "../../src/engine/formulaSyntax.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** What each formula answers in Sheet1, beside A1 = 1, B1 = 2, and the errors reported for it. */
function answered(formula: string): { value: CellValue; errors: string[] } {
  const [sheet] = calculateWorkbook([{ name: "Sheet1", data: [[1, 2], [{ v: formula }]] }]);
  return { value: sheet?.data[1]?.[0] ?? null, errors: (sheet?.errors ?? []).map((error) => error.error) };
}

const REFUSED = [
  "1**2",
  "2**3",
  "1&&2",
  "1==1",
  "1!=2",
  "1//2",
  "1^^2",
  "1=<2",
  "1><2",
  "1=>2",
  "*1",
  "1+*2",
  "1,2",
  "1;2",
  "SUM(1,2);3",
  "SUM(1;2)",
  "(1;2)",
  "IF(1**2,1,0)",
  "A1,B1",
  '"a" "b"',
  '"a"B1',
  'B1"a"',
  'TRUE"a"',
  '{1}"a"',
  "1< >2",
  'A1< >""',
  "A1> =B1",
  "SUM(1,2",
  "(1+2",
  "1+2)",
  '"abc',
  '"a""',
  'Table1[Col]"x"',
];
const ACCEPTED = [
  "1++2",
  "1--2",
  "-1",
  "+A1",
  "1%",
  "1%%",
  "A1<>B1",
  "A1<=B1",
  "A1>=B1",
  "A1=-B1",
  "A1&-B1",
  "(A1,B1)",
  "SUM((A1,B1))",
  "SUM(A1,B1)",
  "SUM(A1,,B1)",
  "IF(,1,2)",
  "{1,2;3,4}",
  "SUM({1,2;3,4})",
  '"1**2,3;4"',
  "'My Sheet'!A1*2",
  "売上!A1*2",
  "LET(売上,5,売上*2)",
  "A1# *2",
  "@A1:A2",
  "#SPILL!%",
  "#N/A+1",
  "LAMBDA(x,x*2)(3)",
  "A1 B1",
  "A1:B2 B1:C3",
  "A1:B2 6:3",
  "(A1) (B1)",
  "SUM (A1,B1)",
  "Table1[Col 1]",
  "SUM(T[@[Q'''#1]])",
  'T[a"b]',
  "[Book1]Sheet1!A1+1",
  "Table1[[#Headers],[Col 1]]",
  "T[[#Data],[a]] B1",
  "#REF! B1",
];

describe("operatorsAndSeparatorsInPlace", () => {
  it("refuses an operator Excel does not have, one without its left operand, and a separator outside its brackets", () => {
    REFUSED.forEach((body) => assert.equal(operatorsAndSeparatorsInPlace(body), false, body));
  });

  it("accepts signs, doubled signs, comparisons, unions in brackets, array rows, literals and names in any script", () => {
    ACCEPTED.forEach((body) => assert.equal(operatorsAndSeparatorsInPlace(body), true, body));
  });

  it("accepts the empty formula and whitespace, which other rules judge", () => {
    ["", " ", "\n"].forEach((body) => assert.equal(operatorsAndSeparatorsInPlace(body), true, JSON.stringify(body)));
  });
});

describe("a formula Excel's grammar refuses", () => {
  it("is #ERROR!, reported as a formula Excel cannot read", () => {
    REFUSED.forEach((body) => {
      const { value, errors } = answered(`=${body}`);
      assert.equal(value, "#ERROR!", body);
      assert.match(errors.join("|"), /Excel cannot read this formula/, body);
    });
  });

  it("answers as before where Excel reads it", () => {
    const expected: Record<string, CellValue> = {
      "1++2": 3,
      "1--2": 3,
      "1%%": 0.0001,
      "A1<>B1": true,
      "SUM((A1,B1))": 3,
      "SUM(A1,,B1)": 3,
      '"1**2,3;4"': "1**2,3;4",
    };
    Object.entries(expected).forEach(([body, value]) => assert.deepEqual(answered(`=${body}`), { value, errors: [] }, body));
  });
});
