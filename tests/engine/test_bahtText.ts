// BAHTTEXT: Microsoft's example, the answers three Excel builds recorded in formulon's oracle tests
// (libraz/formulon, Apache-2.0, tests/oracle/*/golden/bahttext.golden.json: Windows 2019, Windows
// 365 and Mac 365), the place rules, and a generated property: a reader of Thai numerals reads each
// answer back to the rounded number. Rerun with BAHTTEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bahtText } from "../../src/engine/bahtText.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

describe("Microsoft's example", () => {
  it("1234", () => assert.equal(formulaValue("=BAHTTEXT(1234)"), "หนึ่งพันสองร้อยสามสิบสี่บาทถ้วน"));
});

describe("answers Excel recorded", () => {
  it("the same in all three builds", () => {
    const recorded: readonly (readonly [string, string])[] = [
      ["=BAHTTEXT(0)", "ศูนย์บาทถ้วน"],
      ["=BAHTTEXT(1)", "หนึ่งบาทถ้วน"],
      ["=BAHTTEXT(7)", "เจ็ดบาทถ้วน"],
      ["=BAHTTEXT(11)", "สิบเอ็ดบาทถ้วน"],
      ["=BAHTTEXT(20)", "ยี่สิบบาทถ้วน"],
      ["=BAHTTEXT(21)", "ยี่สิบเอ็ดบาทถ้วน"],
      ["=BAHTTEXT(1.25)", "หนึ่งบาทยี่สิบห้าสตางค์"],
      ["=BAHTTEXT(-1)", "ลบหนึ่งบาทถ้วน"],
      ["=BAHTTEXT(-100.5)", "ลบหนึ่งร้อยบาทห้าสิบสตางค์"],
      ["=BAHTTEXT(1000001)", "หนึ่งล้านเอ็ดบาทถ้วน"],
      ["=BAHTTEXT(1E15)", "หนึ่งพันล้านล้านบาทถ้วน"],
    ];
    recorded.forEach(([formula, excel]) => assert.equal(formulaValue(formula), excel, formula));
  });
});

describe("places", () => {
  it("ten alone, yi for two tens, et for a last one after another digit", () => {
    assert.equal(bahtText(10), "สิบบาทถ้วน");
    assert.equal(bahtText(12), "สิบสองบาทถ้วน");
    assert.equal(bahtText(101), "หนึ่งร้อยเอ็ดบาทถ้วน");
    assert.equal(bahtText(111), "หนึ่งร้อยสิบเอ็ดบาทถ้วน");
    assert.equal(bahtText(1000000), "หนึ่งล้านบาทถ้วน");
    assert.equal(bahtText(1e12), "หนึ่งล้านล้านบาทถ้วน");
  });

  it("satang alone, and rounded as ROUND rounds", () => {
    assert.equal(bahtText(0.01), "หนึ่งสตางค์");
    assert.equal(bahtText(0.11), "สิบเอ็ดสตางค์");
    assert.equal(bahtText(1.005), "หนึ่งบาทหนึ่งสตางค์");
    assert.equal(bahtText(0.995), "หนึ่งบาทถ้วน");
    assert.equal(bahtText(-0.001), "ศูนย์บาทถ้วน");
  });
});

describe("arguments", () => {
  it("read as DOLLAR reads its number, element by element over a range", () => {
    assert.equal(String(formulaValue('=BAHTTEXT("x")')), "#VALUE!");
    assert.equal(String(formulaValue("=BAHTTEXT(1/0)")), "#DIV/0!");
    assert.equal(formulaValue('=BAHTTEXT("12")'), "สิบสองบาทถ้วน");
    assert.deepEqual(spilledBeside("=BAHTTEXT(A1:A2)", [[1], [2]]), [["หนึ่งบาทถ้วน"], ["สองบาทถ้วน"]]);
  });
});

const DIGIT_WORDS: readonly (readonly [string, number])[] = [
  ["หนึ่ง", 1],
  ["สอง", 2],
  ["สาม", 3],
  ["สี่", 4],
  ["ห้า", 5],
  ["หก", 6],
  ["เจ็ด", 7],
  ["แปด", 8],
  ["เก้า", 9],
  ["เอ็ด", 1],
  ["ยี่", 2],
];
const PLACE_WORDS: readonly (readonly [string, number])[] = [
  ["สิบ", 10],
  ["ร้อย", 100],
  ["พัน", 1000],
  ["หมื่น", 10000],
  ["แสน", 100000],
];
const MILLION_WORD = "ล้าน";
const MILLION = 1000000;

interface Reading {
  readonly total: number;
  readonly group: number;
  readonly digit: number | null;
}

/** One word of a Thai numeral applied to the reading so far. */
function readWord(reading: Reading, word: string): Reading {
  const digit = DIGIT_WORDS.find(([text]) => text === word);
  if (digit) return { ...reading, digit: digit[1] };
  const place = PLACE_WORDS.find(([text]) => text === word);
  if (place) return { ...reading, group: reading.group + (reading.digit ?? 1) * place[1], digit: null };
  assert.equal(word, MILLION_WORD, `unknown word ${word}`);
  return { total: (reading.total + reading.group + (reading.digit ?? 0)) * MILLION, group: 0, digit: null };
}

const WORDS = new RegExp(
  [...DIGIT_WORDS, ...PLACE_WORDS]
    .map(([text]) => text)
    .concat(MILLION_WORD)
    .join("|"),
  "g",
);

/** A Thai numeral read back into its number. */
function numeralValue(text: string): number {
  const words = text.match(WORDS) ?? [];
  assert.equal(words.join(""), text, `every part of ${text} is a numeral word`);
  const reading = words.reduce(readWord, { total: 0, group: 0, digit: null });
  return reading.total + reading.group + (reading.digit ?? 0);
}

/** An answer read back into [negative, baht, satang]. */
function readBack(answer: string): [boolean, number, number] {
  const negative = answer.startsWith("ลบ");
  const body = negative ? answer.slice("ลบ".length) : answer;
  if (body === "ศูนย์บาทถ้วน") return [negative, 0, 0];
  const [bahtPart = "", satangPart = body] = body.includes("บาท") ? body.split("บาท") : ["", body];
  const satang = satangPart === "ถ้วน" ? 0 : numeralValue(satangPart.replace(/สตางค์$/, ""));
  return [negative, bahtPart === "" ? 0 : numeralValue(bahtPart), satang];
}

const baseSeed = Number(process.env["BAHTTEXT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const MAX_WHOLE_DIGITS = 15;
const MAX_DIGITS_WITH_SATANG = 12;
const ZERO_CHANCE = 0.4;
const SATANG_PER_BAHT = 100;

/** Digits with many zeros, so that empty places and whole empty groups come up. */
function wholeDigits(random: Random, count: number): number {
  const digits = Array.from({ length: count }, (_, index) => (index > 0 && random() < ZERO_CHANCE ? 0 : 1 + Math.floor(random() * 9)));
  return Number(digits.join(""));
}

describe(`generated numbers (seed ${baseSeed})`, () => {
  it("read back to the rounded baht and satang", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const withSatang = random() < 1 / 2;
      const baht = random() < 1 / 10 ? 0 : wholeDigits(random, 1 + Math.floor(random() * (withSatang ? MAX_DIGITS_WITH_SATANG : MAX_WHOLE_DIGITS)));
      const satang = withSatang ? Math.floor(random() * SATANG_PER_BAHT) : 0;
      const negative = random() < 1 / 2;
      const value = (negative ? -1 : 1) * (baht + satang / SATANG_PER_BAHT);
      const answer = bahtText(value);
      const isZero = baht === 0 && satang === 0;
      assert.deepEqual(readBack(answer), [negative && !isZero, baht, satang], `seed ${baseSeed}: ${value} -> ${answer}`);
    });
  });
});
