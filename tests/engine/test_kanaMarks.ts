// The long-vowel and iteration marks read as the kana they stand for, as ICU's Japanese tailoring
// reads them. The generated check measures every kana before every mark against this runtime's
// Intl.Collator("ja").

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expandedKanaMarks, largeKana } from "../../src/engine/kanaMarks.ts";

const range = (first: number, last: number): string[] => Array.from({ length: last - first + 1 }, (_, offset) => String.fromCodePoint(first + offset));
const HIRAGANA = range(0x3041, 0x3096);
const KATAKANA = range(0x30a1, 0x30fa);
const HALF_WIDTH_KANA = range(0xff66, 0xff9d);
const MARKS = ["ー", "ゝ", "ゞ", "ヽ", "ヾ"];

describe("expandedKanaMarks", () => {
  it("reads a long-vowel mark after a kana as that kana's vowel", () => {
    assert.equal(expandedKanaMarks("かー"), "かア");
    assert.equal(expandedKanaMarks("ギー"), "ギイ");
    assert.equal(expandedKanaMarks("ゅー"), "ゅウ");
    assert.equal(expandedKanaMarks("ヴー"), "ヴウ");
    assert.equal(expandedKanaMarks("ｹー"), "ｹエ");
    assert.equal(expandedKanaMarks("ヲー"), "ヲオ");
    assert.equal(expandedKanaMarks("データ"), "デエタ");
  });

  it("reads an iteration mark as the kana before it, unvoiced, or voiced for ゞ and ヾ", () => {
    assert.equal(expandedKanaMarks("かゝ"), "かカ");
    assert.equal(expandedKanaMarks("ぎゝ"), "ぎキ");
    assert.equal(expandedKanaMarks("かゞ"), "かガ");
    assert.equal(expandedKanaMarks("ハヾ"), "ハバ");
    assert.equal(expandedKanaMarks("ぱゝ"), "ぱハ");
    assert.equal(expandedKanaMarks("ｶヽ"), "ｶカ");
    assert.equal(expandedKanaMarks("ヵヾ"), "ヵガ");
  });

  it("repeats が and げ voiced, as ICU's tailoring does", () => {
    assert.equal(expandedKanaMarks("がゝ"), "がガ");
    assert.equal(expandedKanaMarks("ゲヽ"), "ゲゲ");
    assert.equal(expandedKanaMarks("がゞ"), "がガ゙");
  });

  it("follows a kana with a combining voiced mark where no voiced kana composes", () => {
    assert.equal(expandedKanaMarks("アヾ"), "アア゙");
  });

  it("composes the text first, so a decomposed voiced kana is a kana", () => {
    assert.equal(expandedKanaMarks("ガー"), "ガア");
    assert.equal(expandedKanaMarks("がゝ"), "がガ");
  });
});

describe("expandedKanaMarks", () => {
  it("leaves a mark that stands for no kana as it is", () => {
    assert.equal(expandedKanaMarks("ー"), "ー");
    assert.equal(expandedKanaMarks("んー"), "んー");
    assert.equal(expandedKanaMarks("ﾝー"), "ﾝー");
    assert.equal(expandedKanaMarks("ｶｰ"), "ｶｰ", "the half-width mark is never read");
    assert.equal(expandedKanaMarks("ｶﾞー"), "ｶﾞー", "a half-width voiced mark is no kana");
    assert.equal(expandedKanaMarks("aー"), "aー");
    assert.equal(expandedKanaMarks("日ー"), "日ー");
    assert.equal(expandedKanaMarks("ーー"), "ーー");
    assert.equal(expandedKanaMarks("かーー"), "かアー", "a mark repeats the character before it, not what that was read as");
    assert.equal(expandedKanaMarks("かヽ"), "かヽ", "a katakana mark after hiragana");
    assert.equal(expandedKanaMarks("カゝ"), "カゝ", "a hiragana mark after katakana");
    assert.equal(expandedKanaMarks("ゝゝ"), "ゝゝ");
    assert.equal(expandedKanaMarks("か\u0001ー"), "か\u0001ー");
  });

  it("leaves text without marks as it is, composed", () => {
    assert.equal(expandedKanaMarks(""), "");
    assert.equal(expandedKanaMarks("abc😀"), "abc😀");
    assert.equal(expandedKanaMarks("é"), "é");
  });

  it("reads every kana before every mark as Intl.Collator('ja') finds it equal", () => {
    const icu = new Intl.Collator("ja", { sensitivity: "accent" });
    [...HIRAGANA, ...KATAKANA, ...HALF_WIDTH_KANA].forEach((kana) =>
      MARKS.forEach((mark) => {
        const written = kana + mark;
        assert.equal(icu.compare(written, expandedKanaMarks(written)), 0, `${written} read as ${expandedKanaMarks(written)}`);
      }),
    );
  });
});

describe("largeKana", () => {
  it("reads a small katakana as the large one and leaves anything else", () => {
    assert.equal(largeKana("ァ"), "ア");
    assert.equal(largeKana("ヶ"), "ケ");
    assert.equal(largeKana("ア"), "ア");
    assert.equal(largeKana("ぁ"), "ぁ");
    assert.equal(largeKana(""), "");
  });
});
