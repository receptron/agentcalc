// Where a character outside the ASCII table sorts: Latin, kana and the common characters, then the
// kanji (JIS X 0208 in JIS order, then the rest), then every other script. The JIS order is checked
// against this runtime's Intl.Collator("ja").

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scriptOrderWeight } from "../../src/engine/scriptOrder.ts";

const before = (left: string, right: string): boolean => scriptOrderWeight(left) < scriptOrderWeight(right);

/** Every JIS X 0208 kanji, in JIS order, as the runtime's EUC-JP decoder gives them. */
function jisKanji(): string[] {
  const decoder = new TextDecoder("euc-jp");
  const rows = Array.from({ length: 69 }, (_, offset) => 16 + offset);
  const cells = rows.flatMap((row) => Array.from({ length: 94 }, (_, cell) => decoder.decode(new Uint8Array([0xa0 + row, 0xa1 + cell]))));
  return cells.filter((each) => /^\p{Unified_Ideograph}$/u.test(each));
}

describe("scriptOrderWeight", () => {
  it("keeps Latin, kana and the common characters in code point order", () => {
    assert.ok(before("é", "☆"));
    assert.ok(before("☆", "ア"));
    assert.ok(before("ア", "ン"));
    assert.ok(before("ン", "😀"));
  });

  it("puts the kanji after them, and every other script after the kanji", () => {
    assert.ok(before("😀", "一"));
    assert.ok(before("ン", "亜"));
    assert.ok(before("一", "α"));
    assert.ok(before("一", "ж"));
    assert.ok(before("一", "ᄀ"), "a Hangul jamo, as a syllable decomposes");
    assert.ok(before("α", "ж"), "other scripts by code point");
  });

  it("keeps the Han characters that are no ideographs with the common ones", () => {
    assert.ok(before("々", "ア"));
    assert.ok(before("〆", "亜"));
  });

  it("orders JIS X 0208 kanji by JIS, and the other kanji after them by code point", () => {
    assert.ok(before("亜", "一"));
    assert.ok(before("熙", "丂"));
    assert.ok(before("㐀", "丂"), "Extension A has the smaller code point");
    assert.ok(before("丂", "𠀋"));
  });

  it("orders every JIS X 0208 kanji as Intl.Collator('ja') does", () => {
    const icu = new Intl.Collator("ja", { sensitivity: "accent" });
    const kanji = jisKanji();
    assert.ok(kanji.length > 0);
    assert.deepEqual(
      kanji.toSorted((left, right) => scriptOrderWeight(left) - scriptOrderWeight(right)),
      kanji.toSorted(icu.compare),
    );
  });

  it("weighs any one character, a lone surrogate or an unassigned one included", () => {
    assert.ok(Number.isFinite(scriptOrderWeight("\ud800")));
    assert.ok(Number.isFinite(scriptOrderWeight("\u{10ffff}")));
    assert.ok(Number.isFinite(scriptOrderWeight("")));
  });
});
