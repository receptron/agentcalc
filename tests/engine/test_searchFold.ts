// SEARCH folds both texts character by character, as Excel's lookups do, and answers the position in
// the text as written. Expected answers are Mac Excel 365 ja-JP's (formulon's search_fold golden).
// The generated check: with no wildcard, SEARCH answers the first position from which the folded
// within_text starts with the folded find_text. Rerun with SEARCHFOLD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { foldedIndexOf, searchFolded } from "../../src/engine/searchFold.ts";
import { characterFold } from "../../src/engine/textFold.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("searchFolded", () => {
  it("folds each character and maps each folded unit back to where it was written", () => {
    assert.deepEqual(searchFolded("ＡｂC"), { folded: "abc", origins: [0, 1, 2, 3] });
    assert.deepEqual(searchFolded("あア"), { folded: "アア", origins: [0, 1, 2] });
    assert.deepEqual(searchFolded("a😀b"), { folded: "a😀b", origins: [0, 1, 1, 3, 4] });
  });

  it("keeps a character the fold drops, so no position is lost", () => {
    assert.deepEqual(searchFolded("a\u0001b"), { folded: "a\u0001b", origins: [0, 1, 2, 3] });
  });

  it("answers the empty text with only its end", () => {
    assert.deepEqual(searchFolded(""), { folded: "", origins: [0] });
  });
});

describe("foldedIndexOf", () => {
  it("finds the first folded unit at or after a written position", () => {
    const { origins } = searchFolded("a😀b");
    assert.equal(foldedIndexOf(origins, 0), 0);
    assert.equal(foldedIndexOf(origins, 1), 1);
    assert.equal(foldedIndexOf(origins, 2), 3, "inside a pair, the next character");
    assert.equal(foldedIndexOf(origins, 4), 4);
  });

  it("answers the end past the text", () => {
    assert.equal(foldedIndexOf(searchFolded("ab").origins, 9), 2);
    assert.equal(foldedIndexOf([], 0), -1);
  });
});

// [formula, Mac Excel 365 ja-JP's answer]
const RECORDED: readonly (readonly [string, number | string])[] = [
  ['=SEARCH("ア","あいう")', 1],
  ['=SEARCH("あ","アイウ")', 1],
  ['=SEARCH("ア","ｱｲｳ")', 1],
  ['=SEARCH("ａ","ABC")', 1],
  ['=SEARCH("A","ａｂｃ")', 1],
  ['=SEARCH(" ","a　b")', 2],
  ['=SEARCHB("ア","xあいう")', 2],
  ['=SEARCHB("ａ","xABC")', 2],
  ['=SEARCH("c","ＡＢＣ")', 3],
  ['=SEARCH("ä","ÄxÄ",2)', 3],
  ['=SEARCH("ä*ö","ÄxÖ")', 1],
  ['=SEARCH("σ","ς")', 1],
  ['=SEARCH("ガ","ｶﾞ")', "#VALUE!"],
  ['=SEARCH("ｶﾞ","ガ")', "#VALUE!"],
  ['=SEARCH("ss","ß")', "#VALUE!"],
  ['=SEARCH("ß","SS")', "#VALUE!"],
  ['=SEARCH("ae","æ")', "#VALUE!"],
  ['=SEARCH("e","Été")', "#VALUE!"],
  ['=SEARCH("i","İ")', "#VALUE!"],
  ['=SEARCH("ﾞ","゛")', "#VALUE!"],
  ['=SEARCH("ab","a-b")', "#VALUE!"],
];

describe("SEARCH as Mac Excel ja-JP answers it", () => {
  it("answers every recorded case", () => {
    RECORDED.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));
  });

  it("counts the position in the text as written, a pair as one character", () => {
    assert.equal(formulaValue('=SEARCH("ｂ","😀AB")'), 3);
    assert.equal(formulaValue('=SEARCH("a??b","a😀b")'), 1);
    assert.equal(formulaValue('=SEARCH("ア","アxア",2)'), 3);
  });

  it("reads only the ASCII ? * ~ as wildcards, a full-width one as the character it folds to", () => {
    assert.equal(formulaValue('=SEARCH("？","ab?")'), 3);
    assert.equal(formulaValue('=SEARCH("＊","ab*")'), 3);
    assert.equal(formulaValue('=SEARCH("a＊","abc")'), "#VALUE!");
    assert.equal(formulaValue('=SEARCH("ア*ウ","xあいう")'), 2);
    assert.equal(formulaValue('=SEARCH("～ｂ","a~b")'), 2);
  });
});

const baseSeed = Number(process.env["SEARCHFOLD_SEED"] ?? Date.now() % 1_000_000);
const ALPHABET = [..."aAbBcé É-", ..."あアｱァかカｶガ", "ｶﾞ", ..."ａＡｂ１1　 ", ..."ßsσςİiıI😀①", "\u0001"];
const GENERATED_CASES = 1500;
const MAX_FIND = 3;
const MAX_WITHIN = 7;

const foldedCharacters = (characters: readonly string[]): string => characters.map((each) => characterFold(each) || each).join("");

/** The first character position, from 1, where the folded `within` starts with the folded `find`. */
function expectedPosition(find: string, within: string): number | string {
  const characters = Array.from(within);
  const wanted = foldedCharacters(Array.from(find));
  const index = characters.findIndex((_, start) => foldedCharacters(characters.slice(start)).startsWith(wanted));
  return index === -1 ? "#VALUE!" : index + 1;
}

const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`;

describe(`SEARCH without wildcards (seed ${baseSeed})`, () => {
  it("answers the first position where the folded texts match", () => {
    const random = seededRandom(baseSeed);
    const text = (max: number): string => Array.from({ length: Math.floor(random() * max) }, () => pick(random, ALPHABET)).join("");
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [find, within] = [text(MAX_FIND) || "a", text(MAX_WITHIN)];
      const formula = `=SEARCH(${quoted(find)},${quoted(within)})`;
      assert.equal(formulaValue(formula), expectedPosition(find, within), `seed ${baseSeed}: ${formula}`);
    });
  });
});
