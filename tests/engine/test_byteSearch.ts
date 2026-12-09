// SEARCHB's wildcard match, where `?` is one byte: recorded ja-JP answers, and two generated checks.
// A pattern without `?` matches where SEARCH's matcher does. Any pattern matches where a brute-force
// search over every run of characters finds it. Rerun with BYTE_SEARCH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { byteWildcardIndex } from "../../src/engine/byteSearch.ts";
import { characterBytes } from "../../src/engine/byteText.ts";
import { searchFoldedText } from "../../src/engine/searchFold.ts";
import { locateSubstring } from "../../src/engine/functions/text.ts";
import { expectAll } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("SEARCHB's ?", () => {
  it("passes over a double-byte character, as Mac and Win ja-JP Excel record", () =>
    expectAll([
      ['=SEARCHB("?","漢ABC")', 3],
      ['=INDEX(SEARCHB({"?","?"},"漢ABC"),2)', 3],
    ]));

  it("matches a single-byte character, a half-width katakana among them", () =>
    expectAll([
      ['=SEARCHB("?","ｱ漢")', 1],
      ['=SEARCHB("a?c","abc")', 1],
      ['=SEARCHB("?","âｱ")', 3],
    ]));

  it("two of them do not make one double-byte character", () => expectAll([['=SEARCHB("??","漢")', "#VALUE!"]]));

  it("escaped, it is a question mark", () => expectAll([['=SEARCHB("~?","漢?")', 3]]));

  it("leaves * and the folds as SEARCH has them", () =>
    expectAll([
      ['=SEARCHB("*","あいう")', 1],
      ['=SEARCHB("い*","あいう")', 3],
      ['=SEARCHB("ａ","xABC")', 2],
      ['=SEARCHB("ア","xあいう")', 2],
      ['=SEARCHB("b","abcb",3)', 4],
    ]));
});

const baseSeed = Number(process.env["BYTE_SEARCH_SEED"] ?? Date.now() % 1_000_000);
const LETTERS = ["a", "A", "ａ", "b", "あ", "ア", "ｱ", "漢", "â", "é", "ƀ", "😀", "𝐀", " ", "~", "ｶ", "ﾞ", "ガ"];
const WILDCARDS = ["*", "~?", "~*"];
const MAX_FIND = 4;
const MAX_WITHIN = 7;
const textOf = (random: Random, items: readonly string[], most: number): string =>
  Array.from({ length: Math.floor(random() * most) }, () => pick(random, items)).join("");
const unitStarts = (text: string): number[] => Array.from(text).map((_, index, characters) => characters.slice(0, index).join("").length);

interface PatternToken {
  readonly text: string;
  readonly wildcard: boolean;
}

const tokensOf = (find: string): PatternToken[] =>
  Array.from(find.matchAll(/~([\s\S]?)|[\s\S]/gu), ([token, escaped]) => ({
    text: escaped ?? token,
    wildcard: escaped === undefined && (token === "*" || token === "?"),
  })).filter((token) => token.text !== "");
const folded = (character: string): string => searchFoldedText(character).toLowerCase();

function tokenMatches(token: PatternToken, character: string): boolean {
  return token.wildcard ? characterBytes(character) === 1 : folded(token.text) === folded(character);
}

/** Whether the tokens match the characters whole, trying every way a `*` can end. */
function matchesWhole(tokens: readonly PatternToken[], characters: readonly string[]): boolean {
  const memo = new Map<string, boolean>();
  const from = (index: number, character: number): boolean => {
    const key = `${index},${character}`;
    const token = tokens[index];
    const next = characters[character];
    const result =
      memo.get(key) ??
      (token === undefined
        ? next === undefined
        : token.wildcard && token.text === "*"
          ? from(index + 1, character) || (next !== undefined && from(index, character + 1))
          : next !== undefined && tokenMatches(token, next) && from(index + 1, character + 1));
    memo.set(key, result);
    return result;
  };
  return from(0, 0);
}

/** The first unit at or after `start` where some run of characters matches `find`, or -1. */
function bruteForce(find: string, within: string, start: number): number {
  const tokens = tokensOf(find);
  const characters = Array.from(within);
  const starts = unitStarts(within);
  const runLengths = (index: number): number[] => Array.from({ length: characters.length - index + 1 }, (_, length) => length);
  const matchesAt = (index: number): boolean => runLengths(index).some((length) => matchesWhole(tokens, characters.slice(index, index + length)));
  const first = characters.findIndex((_, index) => (starts[index] ?? 0) >= start && matchesAt(index));
  return first === -1 ? -1 : (starts[first] ?? -1);
}

describe(`generated searches (seed ${baseSeed})`, () => {
  it("without ?, the match is where SEARCH's matcher finds it", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const find = textOf(random, [...LETTERS, ...WILDCARDS], MAX_FIND) || "a";
      const within = textOf(random, LETTERS, MAX_WITHIN);
      // A `~` written before `~?` escapes the `~`, which leaves the `?` a wildcard.
      if (tokensOf(find).some((token) => token.wildcard && token.text === "?")) return;
      unitStarts(within).forEach((start) => {
        const searched = locateSubstring(find, within, start, { caseInsensitive: true });
        const expected = typeof searched === "number" ? searched - 1 : -1;
        assert.equal(byteWildcardIndex(find, within, start), expected, `seed ${baseSeed}: ${JSON.stringify([find, within, start])}`);
      });
    });
  });

  it("with ?, the match is where a brute-force search finds it, and ? never stands for a double-byte character", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 2000 }).forEach(() => {
      const find = textOf(random, [...LETTERS, ...WILDCARDS, "?", "?"], MAX_FIND) || "?";
      const within = textOf(random, LETTERS, MAX_WITHIN);
      unitStarts(within).forEach((start) => {
        assert.equal(byteWildcardIndex(find, within, start), bruteForce(find, within, start), `seed ${baseSeed}: ${JSON.stringify([find, within, start])}`);
      });
    });
  });
});
