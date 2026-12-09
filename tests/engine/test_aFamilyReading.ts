// How the A functions read one value by where it came from (src/engine/aFamilyReading.ts), and the
// generated check: over mixes of references, written values and array constants, each A function
// equals its plain function over the numbers the rule counts, and the plain aggregates read an array
// constant as a reference holding its elements. Rerun with AFAMILY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aFamilyNumbers, type SourcedValue, type ValueSource } from "../../src/engine/aFamilyReading.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { countedNumbers, generatedMix, type Cell, type Mix } from "./aFamilyMixes.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { seededRandom } from "./seededRandom.ts";

const zero = aFamilyNumbers("zero", false);
const skipped = aFamilyNumbers("skipped", false);
const SOURCES: ValueSource[] = ["written", "reference", "arrayConstant"];

const asReference = (value: CellValue): SourcedValue => ({ value, source: "reference" });
const asWritten = (value: CellValue): SourcedValue => ({ value, source: "written" });
const asArrayElement = (value: CellValue): SourcedValue => ({ value, source: "arrayConstant" });

describe("aFamilyNumbers", () => {
  it("reads a reference's logical as 1 or 0 and its text as 0, and skips a blank", () => {
    assert.deepEqual(
      [true, false, "x", "12", "", 4].map((value) => skipped(asReference(value))),
      [[1], [0], [0], [0], [], [4]],
    );
  });

  it("reads a written value as SUM does: number text its number, other text and empty text #VALUE!", () => {
    assert.deepEqual(
      [true, false, "12", "x", "", -2].map((value) => skipped(asWritten(value))),
      [[1], [0], [12], [VALUE_ERROR], [VALUE_ERROR], [-2]],
    );
  });

  it("counts only an array constant's numbers, AVERAGEA its text as 0", () => {
    const values: CellValue[] = [true, false, "x", "1", "", 0.5];
    assert.deepEqual(
      values.map((value) => skipped(asArrayElement(value))),
      [[], [], [], [], [], [0.5]],
    );
    assert.deepEqual(
      values.map((value) => zero(asArrayElement(value))),
      [[], [], [0], [0], [0], [0.5]],
    );
  });

  it("passes an error on from any source", () => {
    SOURCES.forEach((source) => assert.deepEqual(zero({ value: NA_ERROR, source }), [NA_ERROR]));
  });
});

describe("an array constant in parentheses", () => {
  it("is read as the array constant", () => {
    assert.equal(formulaValue('=MINA(({"x";1;2}))'), 1);
    assert.equal(formulaValue("=AVERAGEA((({TRUE;1;2})))"), 1.5);
  });
});

const baseSeed = Number(process.env["AFAMILY_SEED"] ?? Date.now() % 1_000_000);
const MIXES = 150;
const PLAIN: Readonly<Record<string, string>> = {
  AVERAGEA: "AVERAGE",
  MAXA: "MAX",
  MINA: "MIN",
  STDEVA: "STDEV.S",
  STDEVPA: "STDEV.P",
  VARA: "VAR.S",
  VARPA: "VAR.P",
};
const NUMBER_ONLY = ["SUM", "AVERAGE", "MAX", "MIN", "COUNT", "STDEV.S", "VAR.P", "MEDIAN", "PRODUCT"];

function valueBeside(column: Cell[], formula: string): CellValue {
  const data = [...column.map((v) => [{ v }]), [{ v: formula }]];
  return new SpreadsheetEngine().calculate({ name: "S", data }).data[column.length]?.[0] ?? "";
}

function expectedOf(mix: Mix, name: string): CellValue {
  const counted = countedNumbers(mix, name === "AVERAGEA");
  if (typeof counted === "string") return counted;
  if (counted.length === 0) return name === "MAXA" || name === "MINA" ? 0 : "#DIV/0!";
  return formulaValue(`=${PLAIN[name] ?? name}(${counted.join(",")})`);
}

const assertSame = (actual: CellValue, expected: CellValue, label: string): void =>
  typeof expected === "number" ? assertRelativelyClose(actual, expected, label) : assert.equal(actual, expected, label);

/** An array constant written into the column below the mix's cells, so a reference can hold its elements. */
const ARRAY_IN_COLUMN = /^\{(.*)\}$/;

describe(`generated mixes (seed ${baseSeed})`, () => {
  it("each A function equals its plain function over the numbers the rule counts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: MIXES }).forEach(() => {
      const mix = generatedMix(random);
      const list = mix.args.map(({ text }) => text).join(",");
      Object.keys(PLAIN).forEach((name) =>
        assertSame(valueBeside(mix.column, `=${name}(${list})`), expectedOf(mix, name), `seed ${baseSeed}: ${name}(${list}) ${JSON.stringify(mix.column)}`),
      );
    });
  });

  it("the plain aggregates read an array constant as a reference holding its elements", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: MIXES }).forEach(() => {
      const constant = generatedMix(random).args.find(({ text }) => ARRAY_IN_COLUMN.test(text))?.text;
      if (constant === undefined) return;
      const cells = (ARRAY_IN_COLUMN.exec(constant)?.[1] ?? "").split(";").map((element) => `=${element}`);
      NUMBER_ONLY.forEach((name) =>
        assertSame(valueBeside(cells, `=${name}(A1:A${cells.length})`), formulaValue(`=${name}(${constant})`), `seed ${baseSeed}: ${name}(${constant})`),
      );
    });
  });
});
