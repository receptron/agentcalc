// The text order comparisons use: Excel's, case ignored and accents counted, written as a table
// rather than taken from the runtime's ICU so that every machine answers alike. The ASCII table
// was measured from Intl.Collator("en"); the generated check below keeps it honest against this
// runtime's ICU. Rerun one seed with COLLATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareText } from "../../src/engine/textCollation.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const sign = (value: number): number => (value > 0 ? 1 : value < 0 ? -1 : 0);

describe("compareText", () => {
  it("ignores case", () => {
    assert.equal(compareText("Apple", "aPPLE"), 0);
    assert.equal(compareText("É", "é"), 0);
    assert.ok(compareText("a", "B") < 0);
  });

  it("treats a composed and a decomposed accent as the same", () => {
    assert.equal(compareText("é", "e\u0301"), 0);
    assert.equal(compareText("É", "e\u0301"), 0);
    assert.ok(compareText("e\u0301", "f") < 0);
  });

  it("counts accents, after the base letters", () => {
    assert.ok(compareText("e", "é") < 0);
    assert.ok(compareText("é", "f") < 0);
    assert.ok(compareText("ä", "a b") < 0, "the base letters decide before the accent does");
  });

  it("orders the accents as ICU's English does, not by code point", () => {
    assert.ok(compareText("á", "à") < 0, "U+0301 has the larger code point, and still sorts first");
    assert.ok(compareText("a\u0301", "a\u0300") < 0);
    assert.ok(compareText("â", "ä") < 0);
    assert.ok(compareText("a\u0327", "ą") < 0, "the cedilla before the ogonek");
  });

  it("ignores the grapheme joiner, and reads a superscript letter as that letter", () => {
    assert.equal(compareText("e\u034f", "e"), 0);
    assert.equal(compareText("a\u0364", "ae"), 0);
    assert.ok(compareText("a\u0364", "af") < 0);
  });

  it("puts punctuation before digits before letters", () => {
    assert.ok(compareText("_", "1") < 0);
    assert.ok(compareText("9", "a") < 0);
    assert.ok(compareText("a b", "a-b") < 0);
    assert.ok(compareText("10", "9") < 0, "text, so digit by digit");
  });

  it("puts other scripts after ASCII, by code point", () => {
    assert.ok(compareText("z", "あ") < 0);
    assert.ok(compareText("ア", "イ") < 0);
    assert.ok(compareText("ア", "日") < 0);
  });
});

describe("compareText", () => {
  it("orders the whitespace controls before the space, as ICU does", () => {
    assert.ok(compareText("\t", " ") < 0);
    assert.ok(compareText("x\ty", "x y") < 0);
    assert.ok(compareText("\n", "\r") < 0);
  });

  it("ignores the other control characters inside a text, as Excel does", () => {
    assert.equal(compareText("a\u0001b", "ab"), 0);
    assert.equal(compareText("a\u007fb", "ab"), 0);
    assert.ok(compareText("\u0000b", "a") > 0);
  });

  it("counts a run of them that ends a text, as one unit before every character", () => {
    assert.ok(compareText("a\u0001", "a") > 0);
    assert.ok(compareText("a\u007f", "a") > 0);
    assert.equal(compareText("a\u0001\u0002", "a\u00ad"), 0);
    assert.ok(compareText("a\u0001", "a\t") < 0);
  });

  it("compares a character outside the BMP by its code point", () => {
    assert.ok(compareText("\uFFFD", "😀") < 0, "as UTF-16 halves, the emoji would come first");
    assert.ok(compareText("😀", "😁") < 0);
  });

  it("puts a prefix first and the empty text before everything", () => {
    assert.ok(compareText("ab", "abc") < 0);
    assert.ok(compareText("", " ") < 0);
    assert.equal(compareText("", ""), 0);
  });
});

describe("compareText on Japanese text, as Excel compares it", () => {
  it("finds hiragana and katakana, either width, small and large kana equal", () => {
    assert.equal(compareText("あ", "ア"), 0);
    assert.equal(compareText("ｶ", "カ"), 0);
    assert.equal(compareText("ぁ", "あ"), 0);
    assert.equal(compareText("っ", "ツ"), 0);
    assert.equal(compareText("ゔ", "ヴ"), 0);
    assert.equal(compareText("りんご", "ﾘﾝｺﾞ"), 0);
  });

  it("finds a half-width voiced kana equal to the composed one, however it is written", () => {
    assert.equal(compareText("ｶﾞ", "ガ"), 0);
    assert.equal(compareText("ﾊﾟ", "パ"), 0);
    assert.equal(compareText("カ\u3099", "ガ"), 0);
  });

  it("keeps voiced and unvoiced kana, and different kanji, apart", () => {
    assert.ok(compareText("カ", "ガ") < 0);
    assert.ok(compareText("ハ", "パ") < 0);
    assert.notEqual(compareText("東京", "東都"), 0);
    assert.notEqual(compareText("日", "曰"), 0);
    assert.notEqual(compareText("中", "仲"), 0);
  });

  it("reads a long-vowel mark after a kana as its vowel, and an iteration mark as the kana it repeats", () => {
    assert.equal(compareText("かー", "かあ"), 0);
    assert.equal(compareText("カー", "カア"), 0);
    assert.equal(compareText("かゝ", "かか"), 0);
    assert.equal(compareText("かゞ", "かが"), 0);
    assert.equal(compareText("カヽ", "カカ"), 0);
    assert.ok(compareText("がゝ", "がか") > 0, "が repeats voiced, as ICU's Japanese order has it");
    assert.ok(compareText("かー", "か") > 0);
  });

  it("keeps a mark that stands for no kana as a character after the symbols and before every kana", () => {
    assert.ok(compareText("ｶｰ", "カー") < 0, "the half-width mark is never a vowel");
    assert.ok(compareText("ｶﾞー", "ガー") < 0, "nor is a mark after a half-width voiced mark");
    assert.ok(compareText("んー", "ん") > 0);
    assert.ok(compareText("んー", "んあ") < 0);
    assert.ok(compareText("中ー", "中") > 0);
    assert.ok(compareText("かヽ", "かか") < 0, "a katakana iteration mark after hiragana repeats nothing");
    assert.ok(compareText("ヽ", "ー") < 0);
  });

  it("weighs voicing as an accent, after the letters", () => {
    assert.ok(compareText("ﾃｰﾀ", "デー") < 0);
    assert.ok(compareText("ガー", "ｶｰｶ") > 0);
    assert.ok(compareText("ガ", "カa") < 0);
    assert.ok(compareText("バ", "パ") < 0);
  });

  it("puts kanji in JIS order after the kana, and other scripts after the kanji", () => {
    assert.ok(compareText("亜", "一") < 0);
    assert.ok(compareText("阿", "愛") < 0);
    assert.ok(compareText("ン", "亜") < 0);
    assert.ok(compareText("あ", "α") < 0);
    assert.ok(compareText("家", "가") < 0);
    assert.ok(compareText("熙", "丂") < 0, "a kanji outside JIS X 0208 after every one in it");
    assert.ok(compareText("々", "a") > 0 && compareText("々", "ア") < 0, "々 is no ideograph");
  });

  it("folds the ideographic space as a space", () => {
    assert.equal(compareText("　", " "), 0);
    assert.ok(compareText("a　b", "ab") < 0);
  });
});

describe("compareText on compatibility forms, as Excel compares them", () => {
  it("folds full-width, circled, superscript and roman forms, and ligatures", () => {
    assert.equal(compareText("Ａ", "a"), 0);
    assert.equal(compareText("１", "1"), 0);
    assert.equal(compareText("①", "1"), 0);
    assert.equal(compareText("²", "2"), 0);
    assert.equal(compareText("Ⅰ", "i"), 0);
    assert.equal(compareText("ĳ", "ij"), 0);
  });

  it("reads ß as ss and the final sigma as σ, but keeps æ and accents", () => {
    assert.equal(compareText("straße", "strasse"), 0);
    assert.ok(compareText("straße", "strasze") < 0);
    assert.equal(compareText("ς", "σ"), 0);
    assert.notEqual(compareText("æ", "ae"), 0);
    assert.notEqual(compareText("ä", "a"), 0);
  });

  it("ignores the soft hyphen and the zero-width space inside a text", () => {
    assert.equal(compareText("a\u00adb", "ab"), 0);
    assert.equal(compareText("a\u200bb", "ab"), 0);
    assert.ok(compareText("a\u200b", "a") > 0);
  });

  it("orders compatibility jamo with the syllables they spell", () => {
    assert.ok(compareText("ㄱ", "가") < 0);
    assert.ok(compareText("각", "가ㄱ") > 0);
  });
});

const ASCII_PRINTABLE = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index));
const ACCENTED = ["é", "É", "è", "ä", "Ö", "ñ", "ç"];
// Each form Excel folds away and what it compares as.
const FOLDED_FORMS: Readonly<Record<string, string>> = Object.fromEntries([
  ["あ", "ア"],
  ["ぁ", "ア"],
  ["ｱ", "ア"],
  ["ｧ", "ア"],
  ["ｶﾞ", "ガ"],
  ["ﾊﾟ", "パ"],
  ["っ", "ツ"],
  ["ゃ", "ヤ"],
  ["ゔ", "ヴ"],
  ["Ａ", "a"],
  ["１", "1"],
  ["①", "1"],
  ["²", "2"],
  ["Ⅰ", "i"],
  ["ĳ", "ij"],
  ["ß", "ss"],
  ["ς", "σ"],
  ["　", " "],
  ["\u00ad", ""],
  ["\u200b", ""],
]);
const JAPANESE = Array.from("あぁかがぱアァカガパｱｧｶｶﾞﾊﾟっつッツゃやャヤゔヴ日本東京中");
// Kana of every form (a half-width voiced mark only after its kana), the marks and JIS kanji: the
// characters whose order Mac Excel's ja-JP comparison takes from ICU's Japanese tailoring.
const JAPANESE_ORDERED = [...Array.from("あぁかがぱアァカガパｱｧｶっツゃヤゔヴンんﾝヵヶゐヰをヲ"), "ｶﾞ", "ﾊﾟ", ..."ーｰゝゞヽヾ", ..."亜一阿愛日本東京中熙丼"];
const COMBINING_MARKS = Array.from({ length: 0x70 }, (_, index) => String.fromCodePoint(0x300 + index));
const baseSeed = Number(process.env["COLLATION_SEED"] ?? Date.now() % 1_000_000);

/** compareText orders the two texts as `icu` does. */
const assertOrdersAs = (icu: Intl.Collator, left: string, right: string): void =>
  assert.equal(sign(compareText(left, right)), sign(icu.compare(left, right)), `seed ${baseSeed}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`);
const GENERATED_PAIRS = 3000;
const REPEATED_POOL = 40;
const SHARED_STEM_LENGTH = 6;

function generatedText(random: () => number, alphabet: readonly string[]): string {
  return Array.from({ length: Math.floor(random() * 5) }, () => pick(random, alphabet)).join("");
}

describe(`compareText over generated text (seed ${baseSeed})`, () => {
  it("orders ASCII text as this runtime's Intl.Collator('en') does", () => {
    const icu = new Intl.Collator("en", { sensitivity: "accent" });
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [generatedText(random, ASCII_PRINTABLE), generatedText(random, ASCII_PRINTABLE)];
      assertOrdersAs(icu, left, right);
    });
  });

  it("orders accented Latin text, composed or decomposed, as this runtime's Intl.Collator('en') does", () => {
    const icu = new Intl.Collator("en", { sensitivity: "accent" });
    const random = seededRandom(baseSeed + 3);
    const accentedLetter = (): string => {
      const letter = pick(random, ["a", "E", "o", "n", "c", "x", " ", "-"]);
      const marks = Array.from({ length: Math.floor(random() * 3) }, () => pick(random, COMBINING_MARKS)).join("");
      const text = letter + marks;
      return random() < 0.5 ? text.normalize("NFC") : text;
    };
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [0, 1].map(() => Array.from({ length: 1 + Math.floor(random() * 3) }, accentedLetter).join(""));
      assert.equal(
        sign(compareText(left ?? "", right ?? "")),
        sign(icu.compare(left ?? "", right ?? "")),
        `seed ${baseSeed}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`,
      );
    });
  });

  it("answers a text compared again and again as on its first comparison, as a lookup compares it", () => {
    const icu = new Intl.Collator("en", { sensitivity: "accent" });
    const random = seededRandom(baseSeed + 4);
    const stem = Array.from({ length: SHARED_STEM_LENGTH }, () => pick(random, ASCII_PRINTABLE)).join("");
    const pool = Array.from({ length: REPEATED_POOL }, () => `${stem}${generatedText(random, [...ASCII_PRINTABLE, ...ACCENTED])}`);
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [pick(random, pool), pick(random, pool)];
      assertOrdersAs(icu, left, right);
    });
  });

  it("is antisymmetric, and equal only for text that differs in case alone", () => {
    const random = seededRandom(baseSeed + 1);
    const alphabet = [...ASCII_PRINTABLE.slice(0, 40), "a", "A", "b", "B", ...ACCENTED];
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [generatedText(random, alphabet), generatedText(random, alphabet)];
      const label = `seed ${baseSeed}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`;
      assert.equal(sign(compareText(left, right)), sign(-compareText(right, left)), label);
      assert.equal(compareText(left, right) === 0, left.toLowerCase() === right.toLowerCase(), label);
    });
  });
});

describe(`compareText over generated text (seed ${baseSeed})`, () => {
  it("finds Japanese text equal exactly when this runtime's Intl.Collator('ja') does, at accent strength", () => {
    // ICU's Japanese tailoring sets kana type, width and size apart at the strength accent sensitivity
    // ignores, and voicing at the one it keeps.
    const icu = new Intl.Collator("ja", { sensitivity: "accent" });
    const random = seededRandom(baseSeed + 5);
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [generatedText(random, JAPANESE), generatedText(random, JAPANESE)];
      assert.equal(compareText(left, right) === 0, icu.compare(left, right) === 0, `seed ${baseSeed}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`);
    });
  });

  it("orders kana, the long-vowel and iteration marks and JIS kanji as this runtime's Intl.Collator('ja') does", () => {
    const icu = new Intl.Collator("ja", { sensitivity: "accent" });
    const random = seededRandom(baseSeed + 7);
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [generatedText(random, JAPANESE_ORDERED), generatedText(random, JAPANESE_ORDERED)];
      assertOrdersAs(icu, left, right);
    });
  });

  it("compares a text as it compares the text with each folded form written as what it folds to", () => {
    const random = seededRandom(baseSeed + 6);
    const pieces = [...ASCII_PRINTABLE, ...ACCENTED, "日", "カ", ...Object.keys(FOLDED_FORMS), ...Object.keys(FOLDED_FORMS)];
    const folded = (parts: readonly string[]): string => parts.map((part) => FOLDED_FORMS[part] ?? part).join("");
    Array.from({ length: GENERATED_PAIRS }).forEach(() => {
      const [left, right] = [0, 1].map(() => Array.from({ length: Math.floor(random() * 5) }, () => pick(random, pieces)));
      const [leftText, rightText] = [(left ?? []).join(""), (right ?? []).join("")];
      if (/[\u00ad\u200b]$/u.test(leftText) || /[\u00ad\u200b]$/u.test(rightText)) return;
      const label = `seed ${baseSeed}: ${JSON.stringify(leftText)} vs ${JSON.stringify(rightText)}`;
      assert.equal(sign(compareText(leftText, rightText)), sign(compareText(folded(left ?? []), folded(right ?? []))), label);
    });
  });

  it("sorts consistently: every neighbour in a sorted list is in order", () => {
    const random = seededRandom(baseSeed + 2);
    const alphabet = [...ASCII_PRINTABLE, ...ACCENTED, ...JAPANESE, "ー", "ゝ", "ß", "①", "\u0001"];
    const sorted = Array.from({ length: 300 }, () => generatedText(random, alphabet)).toSorted(compareText);
    sorted
      .slice(1)
      .forEach((text, index) =>
        assert.ok(compareText(sorted[index] ?? "", text) <= 0, `seed ${baseSeed}: ${JSON.stringify(sorted[index])} then ${JSON.stringify(text)}`),
      );
  });
});
