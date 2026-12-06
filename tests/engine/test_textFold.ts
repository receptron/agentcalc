// The character-by-character fold Excel's lookups and wildcard patterns use, and the wildcard
// matcher over it. Expected answers are Mac Excel 365's (formulon's collation and search_fold goldens).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { characterFold, composedCharacterFold, foldedKana, hasWildcard, unescapedPattern, wildcardMatcher } from "../../src/engine/textFold.ts";

const sameFold = (left: string, right: string): boolean => characterFold(left) === characterFold(right);

describe("foldedKana", () => {
  it("reads hiragana as katakana and small kana as large", () => {
    assert.equal(foldedKana("あ"), "ア");
    assert.equal(foldedKana("ぁ"), "ア");
    assert.equal(foldedKana("ァ"), "ア");
    assert.equal(foldedKana("っ"), "ツ");
    assert.equal(foldedKana("ゃ"), "ヤ");
    assert.equal(foldedKana("ゎ"), "ワ");
    assert.equal(foldedKana("ゕ"), "カ");
    assert.equal(foldedKana("ゔ"), "ヴ");
    assert.equal(foldedKana("ゝ"), "ヽ");
  });

  it("leaves kanji, the long-vowel mark, Latin letters and the empty text as they are", () => {
    ["日", "本", "ー", "a", "", "😀", "ん"].forEach((character) => assert.equal(foldedKana(character), character === "ん" ? "ン" : character));
  });
});

describe("characterFold", () => {
  it("folds case, width, hiragana and small kana, one character to one", () => {
    assert.ok(sameFold("Ａｂｃ", "abc"));
    assert.ok(sameFold("ｱｲｳ", "アイウ"));
    assert.ok(sameFold("あいう", "アイウ"));
    assert.ok(sameFold("ぁ", "あ"));
    assert.ok(sameFold("ゔ", "ヴ"));
    assert.ok(sameFold("　", " "));
    assert.ok(sameFold("ς", "σ"));
  });

  it("folds a compatibility form that is one character", () => {
    assert.ok(sameFold("①", "1"));
    assert.ok(sameFold("²", "2"));
    assert.ok(sameFold("Ⅰ", "i"));
  });

  it("never makes one character two, or two one", () => {
    assert.ok(!sameFold("ß", "ss"));
    assert.ok(!sameFold("ĳ", "ij"));
    assert.ok(!sameFold("ｶﾞ", "ガ"));
    assert.ok(!sameFold("İ", "i"));
    assert.equal(Array.from(characterFold("ｶﾞßĳ")).length, Array.from("ｶﾞßĳ").length);
  });

  it("reads a long-vowel or iteration mark after a kana as the kana it stands for", () => {
    assert.ok(sameFold("かー", "かあ"));
    assert.ok(sameFold("かゝ", "かか"));
    assert.ok(sameFold("カヾ", "カガ"));
    assert.equal(Array.from(characterFold("かーゝ")).length, Array.from("かーゝ").length);
  });

  it("keeps accents, distinct kanji, and the marks that stand for no kana", () => {
    assert.ok(!sameFold("ä", "a"));
    assert.ok(!sameFold("ё", "е"));
    assert.ok(!sameFold("東京", "東都"));
    assert.ok(!sameFold("んー", "んあ"));
    assert.ok(!sameFold("かヽ", "かか"));
    assert.ok(!sameFold("ﾞ", "゛"), "the half-width voiced mark is the combining one, not the spacing one");
  });

  it("composes first, so a decomposed accent folds as the composed one", () => {
    assert.ok(sameFold("é", "É"));
    assert.equal(characterFold(""), "");
  });
});

describe("composedCharacterFold", () => {
  it("composes a half-width kana with its voiced mark, still never expanding a character", () => {
    assert.equal(composedCharacterFold("ｶﾞ"), composedCharacterFold("ガ"));
    assert.equal(composedCharacterFold("ﾊﾟ"), composedCharacterFold("ぱ"));
    assert.notEqual(composedCharacterFold("ß"), composedCharacterFold("ss"));
    assert.notEqual(composedCharacterFold("ĳ"), composedCharacterFold("ij"));
  });
});

describe("wildcard patterns", () => {
  it("tell a wildcard from an escaped one", () => {
    assert.equal(hasWildcard("a*"), true);
    assert.equal(hasWildcard("a?b"), true);
    assert.equal(hasWildcard("a~*"), false);
    assert.equal(hasWildcard("a~~*"), true);
    assert.equal(hasWildcard(""), false);
    assert.equal(unescapedPattern("a~*b~?c~~d~"), "a*b?c~d~");
  });

  it("match folded text, `*` any run and `?` one character", () => {
    const matches = (pattern: string, text: string): boolean => wildcardMatcher(pattern, characterFold)(text);
    assert.ok(matches("Ａ*", "Ab"));
    assert.ok(matches("ｱ*", "アb"));
    assert.ok(matches("あ*", "アb"));
    assert.ok(matches("?Ｂ", "aB"));
    assert.ok(matches("１*", "1b"));
    assert.ok(matches("a*", "a"));
    assert.ok(matches("*", ""));
    assert.ok(matches("a?c", "a\nc"), "`?` stands for a line break too");
    assert.ok(!matches("ｶﾞ*", "ガb"));
    assert.ok(!matches("ｶ*", "ガb"));
    assert.ok(!matches("ß*", "ssb"));
    assert.ok(!matches("a?", "a"));
    assert.ok(!matches("ä*", "ab"));
  });

  it("read regular-expression characters and escaped wildcards literally", () => {
    const matches = (pattern: string, text: string): boolean => wildcardMatcher(pattern, characterFold)(text);
    assert.ok(matches("(a).[b]*", "(A).[B]c"));
    assert.ok(!matches("a.c*", "abc"));
    assert.ok(matches("a~*b*", "a*bc"));
    assert.ok(!matches("a~*b*", "axbc"));
    assert.ok(matches("$^\\|+{}*", "$^\\|+{}"));
  });
});
