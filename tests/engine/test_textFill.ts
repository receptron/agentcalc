// TEXT and the fill `*x` (textFill.ts): Excel writes nothing for it, refuses a wide fill character with
// #VALUE!, and ja-JP reads `＊` and `＿` as `*` and `_`. Recorded answers in fixtures/text-fill-excel.json.
// The generated check: a narrow fill answers as the code without it, a wide one #VALUE!, whatever
// the code and value. Rerun with TEXT_FILL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isWideFillCharacter, withoutFills } from "../../src/engine/textFill.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";

describe("TEXT with a fill, against Excel's recorded answers", () => {
  recordedCases("text-fill-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("isWideFillCharacter", () => {
  it("is true for kana, kanji, Hangul, the ideographic space and the full-width ASCII forms", () => {
    ["あ", "ア", "漢", "円", "한", "　", "Ａ", "０", "＊", "𠀋"].forEach((character) => assert.equal(isWideFillCharacter(character), true, character));
  });

  it("is false for ASCII, Latin, Greek, half-width kana and the full-width signs", () => {
    ["-", " ", "x", "0", "é", "α", "ｱ", "￥", "¥", "€", ""].forEach((character) => assert.equal(isWideFillCharacter(character), false, character));
  });
});

describe("withoutFills", () => {
  it("drops each fill, mark and character, in every section", () => {
    assert.equal(withoutFills("#,##0*-"), "#,##0");
    assert.equal(withoutFills("*x0;*y(0);0*z"), "0;(0);0");
    assert.equal(withoutFills("@*-"), "@");
    assert.equal(withoutFills("＊-0"), "0");
  });

  it("keeps a quoted or escaped asterisk, the skip, and a code without a fill as written", () => {
    assert.equal(withoutFills('"*"0'), '"*"0');
    assert.equal(withoutFills("\\*0"), "\\*0");
    assert.equal(withoutFills("_(0_)"), "_(0_)");
    assert.equal(withoutFills("＿円0"), "＿円0");
    assert.equal(withoutFills(""), "");
    assert.equal(withoutFills("\\𠀋0"), "\\𠀋0");
    assert.equal(withoutFills("_𠀋0"), "_𠀋0");
  });

  it("drops a bare asterisk at the end of the code or before a `;`, and keeps the `;`", () => {
    assert.equal(withoutFills("0*"), "0");
    assert.equal(withoutFills("0*;0"), "0;0");
    assert.equal(withoutFills("＊;0"), ";0");
  });

  it("leaves an asterisk inside a bracket no reader takes as written", () => {
    assert.equal(withoutFills("[h*x]"), "[h*x]");
    assert.equal(withoutFills("[Red*é]0"), "[Red*é]0");
    assert.equal(withoutFills("[Red*あ]0"), "[Red*あ]0");
    assert.equal(withoutFills("[Red]*é0"), "[Red]0");
  });

  it("is null when any fill holds a wide character, whichever section it is in", () => {
    ["0*あ", "*あ0", "0;-0*あ", "@*Ａ", "@*　", "＊円0", "@＊あ", "0*𠀋"].forEach((code) => assert.equal(withoutFills(code), null, code));
  });
});

const baseSeed = Number(process.env.TEXT_FILL_SEED ?? Date.now() % 1_000_000);
const CORES = ["0", "0.00", "#,##0", "0%", "0.0E+00", "# ?/?", "yyyy-mm-dd", "h:mm", "@", "General", "[Red]0", '"x"0', "0_)"];
const NARROW = ["-", ".", " ", "x", "=", "0", "#", "é", "α", "ｱ", "￥"];
const WIDE = ["あ", "漢", "Ａ", "　", "円", "ア", "한", "０"];
const MARKS = ["*", "＊"];
const VALUES = [0, 1.5, -2.25, 1234.5, 43832.75, "ab"];

const textOf = (value: number | string, code: string): unknown => {
  const written = typeof value === "number" ? String(value) : `"${value}"`;
  return formulaValue(`=TEXT(${written},"${code.replaceAll('"', '""')}")`);
};

interface GeneratedCase {
  code: string;
  unfilled: string;
  isWide: boolean;
  value: number | string;
}

/** A code with one fill placed before or after its core, in the first or a second section. */
function generatedCase(random: () => number): GeneratedCase {
  const pick = <T>(items: readonly T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;
  const core = pick(CORES, "0");
  const isWide = random() < 0.5;
  const fill = `${pick(MARKS, "*")}${isWide ? pick(WIDE, "あ") : pick(NARROW, "-")}`;
  const before = random() < 0.5;
  const placed = (mark: string): string => (before ? `${mark}${core}` : `${core}${mark}`);
  const inSecond = random() < 0.5;
  const around = (mark: string): string => (inSecond ? `${core};${placed(mark)}` : placed(mark));
  return { code: around(fill), unfilled: around(""), isWide, value: pick(VALUES, 0) };
}

describe(`generated fills in TEXT (seed ${baseSeed})`, () => {
  it("answer as the code without the fill, or #VALUE! for a wide fill character", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const { code, unfilled, isWide, value } = generatedCase(random);
      const expected = isWide ? "#VALUE!" : textOf(value, unfilled);
      assert.deepEqual(textOf(value, code), expected, `seed ${baseSeed}: ${JSON.stringify(code)} ${value}`);
    });
  });
});
