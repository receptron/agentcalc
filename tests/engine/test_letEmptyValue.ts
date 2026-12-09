// A LET value written empty (`LET(x,,x)`) stands for a blank: the pure rule both ways, Excel's recorded answers
// (tests/engine/fixtures/let-empty-value-excel.json), and generated LETs whose empty value answers as the same
// LET bound to an empty cell, for readers that see a blank value and a blank reference alike.
// Rerun one seed with LET_EMPTY_VALUE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BLANK_ELEMENT_CALL } from "../../src/engine/blankElement.ts";
import { emptyValueText } from "../../src/engine/letEmptyValue.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { valuesOf } from "./formulaColumns.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("emptyValueText", () => {
  it("binds the blank element for a value written empty or as spaces", () => {
    ["", " ", "   ", "\t"].forEach((written) => assert.equal(emptyValueText(written), BLANK_ELEMENT_CALL, JSON.stringify(written)));
  });

  it("is null for a value that is written", () => {
    ["0", '""', "A1", "x", " 1 ", "LAMBDA(a,a)", "{1}"].forEach((written) => assert.equal(emptyValueText(written), null, written));
  });
});

describe("LET with a value written empty, against Excel's recorded answers", () => {
  recordedCases("let-empty-value-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("LET with a value written empty, unchanged around it", () => {
  it("keeps a missing calculation an error and a written value its own", () => {
    assert.equal(formulaValue("=LET(x,,)"), "#ERROR!");
    assert.equal(formulaValue('=LET(x,"",ISBLANK(x))'), false);
    assert.equal(formulaValue("=LET(x,0,y,x+1,y)"), 1);
  });

  it("lets a later name read the blank", () => {
    assert.equal(formulaValue("=LET(x,,y,x+5,y)"), 5);
    assert.equal(formulaValue("=LET(x,1,y,,x+y)"), 1);
  });
});

const READERS = [
  "x",
  "x+n",
  "x*n",
  "x-n",
  "ISBLANK(x)",
  'x&"t"',
  "LEN(x)",
  "N(x)",
  "ISNUMBER(x)",
  "ISTEXT(x)",
  "x=0",
  'x=""',
  "IF(x,1,2)",
  "SUM(x,n)",
  "ABS(x)",
  "-x",
  "TYPE(x)",
];
const NUMBERS = ["0", "1", "2.5", "-3", "10"];
const CASES = 200;
const seed = Number(process.env["LET_EMPTY_VALUE_SEED"] ?? Date.now() % 1_000_000);

/** A LET calculation over x and n (a number), with x bound first or after n, given what x is bound to. */
function calculation(random: Random): (value: string) => string {
  const reader = pick(random, READERS);
  const n = pick(random, NUMBERS);
  const xFirst = random() < 0.5;
  return (value) => (xFirst ? `=LET(x,${value},n,${n},${reader})` : `=LET(n,${n},x,${value},${reader})`);
}

describe("generated LETs with a value written empty", () => {
  it(`answer as the same LET bound to an empty cell (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const bound = calculation(random);
      const [empty, blankCell] = valuesOf([bound(""), bound("Z9")]);
      assert.deepEqual(empty, blankCell, `${bound("")} (seed ${seed})`);
    });
  });
});
