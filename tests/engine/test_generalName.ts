// ja-JP's `G/標準` is General: a code holding it answers as the same code with `General` in its place, in
// TEXT, the cell display and CELL("format"). Checked on examples, on generated codes and values, and
// against Excel's recorded answers (tests/engine/fixtures/general-name-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isGeneralName } from "../../src/engine/formatSections.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { refusesFormatCode } from "../../src/engine/formatCodeRefusal.ts";
import { formatCellForDisplay } from "../../src/engine/cellFormatting.ts";
import { cellFormatCode } from "../../src/engine/cellFormatCode.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const SEED = 20261209;
const GENERATED_CODES = 600;
const MOST_SECTIONS = 4;
const LOW_WORDS = 2 ** 32;
const LCG_MULTIPLIER = 1664525;
const LCG_INCREMENT = 1013904223;
const SMALLEST_NORMAL = 2 ** -1022;
const LARGEST_EXPONENT = 40;
const JAPANESE_NAME = /g\/標準/gi;

/** A seeded generator of numbers in [0, 1). */
function seededRandom(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    return state.value / LOW_WORDS;
  };
}

const NAMES = ["G/標準", "g/標準", "G/標準"];
const BEFORE = [
  "",
  '"x"',
  "\\$",
  "[Red]",
  "[赤]",
  "[色3]",
  "[DBNum1]",
  "[DBNum2]",
  "[DBNum3]",
  "[DBNum4]",
  "[<0]",
  "[>=100]",
  "[=0]",
  "_(",
  "-",
  "(",
  "[$¥-411]",
  "* ",
  "円",
];
const AFTER = ["", '"円"', "_)", ")", "%", " 0", "0", "\\x", "* ", "E+00", ".00", '"a;b"'];
const OTHER_SECTIONS = ["0", "0.00", "#,##0", "0%", "0.0E+00", "# ?/?", '"t"', "", "@", "yyyy/m/d", "General"];
const VALUES = [
  -1234.5,
  1234.5,
  0,
  -0.5,
  1234567890123,
  -1234567890123,
  1e20,
  -1e300,
  0.000012,
  -0.000012,
  SMALLEST_NORMAL / 4,
  -SMALLEST_NORMAL / 4,
  Number.MIN_VALUE,
];

const pick = (random: () => number, items: readonly string[]): string => items[Math.floor(random() * items.length)] ?? "";

/** Codes of one to four sections, most holding a General name between literals, colours, conditions and `[DBNum]`. */
function generatedCodes(): string[] {
  const random = seededRandom(SEED);
  const section = (): string => (random() < 0.7 ? `${pick(random, BEFORE)}${pick(random, NAMES)}${pick(random, AFTER)}` : pick(random, OTHER_SECTIONS));
  return Array.from({ length: GENERATED_CODES }, () => Array.from({ length: 1 + Math.floor(random() * MOST_SECTIONS) }, section).join(";"));
}

/** Numbers of every kind: the fixed ones, and random magnitudes of either sign. */
function generatedValues(): number[] {
  const random = seededRandom(SEED + 1);
  const drawn = Array.from({ length: VALUES.length }, () => (random() - 0.5) * 10 ** Math.floor(random() * LARGEST_EXPONENT - LARGEST_EXPONENT / 2));
  return [...VALUES, ...drawn];
}

const asGeneral = (code: string): string => code.replace(JAPANESE_NAME, "General");

/** Every reading of `code` for `value`; a display that writes the code back writes `General` for the name. */
const readings = (value: number, code: string): string =>
  JSON.stringify([
    formatWithPattern(value, code),
    refusesFormatCode(code),
    formatCellForDisplay({ v: value, f: code }, value, false, false),
    cellFormatCode(code),
  ]).replace(JAPANESE_NAME, "General");

describe("isGeneralName", () => {
  it("is true for General's names alone, in any letter case", () => {
    ["General", "general", "GENERAL", "G/標準", "g/標準"].forEach((code) => assert.equal(isGeneralName(code), true, code));
  });

  it("is false for anything more or other", () => {
    ["", " General", "General;", "G/標準0", '"x"G/標準', "G/표준", "G/通用格式", "Standard", "Geral", "標準", "G/", "0"].forEach((code) =>
      assert.equal(isGeneralName(code), false, code),
    );
  });
});

describe("G/標準 in TEXT's code reader", () => {
  it("writes the number as General does, alone and in sections", () => {
    assert.equal(formatWithPattern(-1234.5, "G/標準"), "-1234.5");
    assert.equal(formatWithPattern(1234567890123, "G/標準"), "1.23457E+12");
    assert.equal(formatWithPattern(1e20, "g/標準"), "1E+20");
    assert.equal(formatWithPattern(-1234.5, "G/標準;(G/標準)"), "(1234.5)");
    assert.equal(formatWithPattern(0, 'G/標準;G/標準;"zero"'), "zero");
  });

  it("keeps literals, conditions and [DBNum] around it", () => {
    assert.equal(formatWithPattern(-1234.5, '"x"G/標準"円"'), "x-1234.5円");
    assert.equal(formatWithPattern(5, '[>100]G/標準;"small"'), "small");
    assert.equal(formatWithPattern(-5, '[<0]"neg";G/標準'), "neg");
    assert.equal(formatWithPattern(1234.5, "[DBNum1]G/標準"), "千二百三十四.五");
  });

  it("writes a subnormal number as 0 without a sign", () => {
    assert.equal(formatWithPattern(-SMALLEST_NORMAL / 4, "G/標準"), "0");
    assert.equal(formatWithPattern(Number.MIN_VALUE, "G/標準"), "0");
  });

  it("declines a section a bracket no reader took leaves unread, as for a number section", () => {
    assert.equal(formatWithPattern(-1234.5, "[h]G/標準"), null);
    assert.equal(formatWithPattern(-1234.5, "[h]General"), null);
    assert.equal(formatWithPattern(-1234.5, "[h]0"), null);
  });

  it("leaves the other locales' names alone", () => {
    ["G/표준", "G/通用格式", "Standard", "Geral"].forEach((code) => assert.notEqual(formatWithPattern(1234.5, code), "1234.5", code));
  });
});

describe("G/標準 as a cell's format", () => {
  it("keeps the number itself, as General does", () => {
    assert.equal(formatCellForDisplay({ v: 1234567890123, f: "G/標準" }, 1234567890123, false, false), 1234567890123);
    assert.equal(formatCellForDisplay({ v: -1234.5, f: "G/標準;[Red](G/標準)" }, -1234.5, false, false), "(1234.5)");
    assert.equal(cellFormatCode("G/標準"), "G");
  });
});

describe("generated codes: G/標準 answers as General", () => {
  it("in TEXT's reader, its refusals, the cell display and CELL(format)", () => {
    const values = generatedValues();
    generatedCodes().forEach((code) =>
      values.forEach((value) => assert.equal(readings(value, code), readings(value, asGeneral(code)), `${value} under ${code}`)),
    );
  });
});

describe("Excel's recorded G/標準 cases", () => {
  recordedCases("general-name-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
