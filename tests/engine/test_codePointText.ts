// The character count LEN, LEFT, RIGHT, MID, REPLACE, FIND and SEARCH share (code-point-text-math.ts):
// one per code point, a lone surrogate one, a combining mark its own; and the `?` that still matches one
// UTF-16 unit (textFold.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  caseMappedInsideBmp,
  characterIndexOfUnit,
  characterLength,
  leftCharacters,
  midCharacters,
  replaceCharacters,
  rightCharacters,
  unitOffsetOfCharacter,
} from "../../src/engine/functions/code-point-text-math.ts";
import { wildcardMatcher } from "../../src/engine/textFold.ts";

const MIXED = "a😀b𐐨c𠀀d";
const HIGH = "\uD83D";
const LOW = "\uDE00";
const COMBINING_ACUTE = "́";

describe("characterLength", () => {
  it("counts a character outside the BMP once", () => {
    assert.equal(characterLength("😀"), 1);
    assert.equal(characterLength("𠀀"), 1);
    assert.equal(characterLength(MIXED), 7);
  });
  it("counts BMP text as its UTF-16 length", () => {
    assert.equal(characterLength(""), 0);
    assert.equal(characterLength("日本語abc"), 6);
  });
  it("counts a lone surrogate, or a pair written backwards, one per unit", () => {
    assert.equal(characterLength(HIGH), 1);
    assert.equal(characterLength(`a${LOW}`), 2);
    assert.equal(characterLength(LOW + HIGH), 2);
  });
  it("counts a combining mark as a character of its own", () => {
    assert.equal(characterLength(`e${COMBINING_ACUTE}`), 2);
  });
});

describe("unitOffsetOfCharacter", () => {
  it("steps over a pair as one character", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((index) => unitOffsetOfCharacter(MIXED, index)),
      [0, 1, 3, 4, 6, 7, 9, 10],
    );
  });
  it("goes on one unit per character past the end", () => {
    assert.equal(unitOffsetOfCharacter(MIXED, 9), 12);
    assert.equal(unitOffsetOfCharacter("abc", 5), 5);
  });
  it("keeps an index before the text, or one that is not a number", () => {
    assert.equal(unitOffsetOfCharacter(MIXED, -1), -1);
    assert.ok(Number.isNaN(unitOffsetOfCharacter(MIXED, Number.NaN)));
    assert.equal(unitOffsetOfCharacter(MIXED, Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
  });
});

describe("characterIndexOfUnit", () => {
  it("answers the pair's own index for an offset between its halves", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((offset) => characterIndexOfUnit(MIXED, offset)),
      [0, 1, 1, 2, 3, 3, 4, 5, 5, 6, 7],
    );
  });
  it("does not read a lone surrogate as half of a pair", () => {
    assert.equal(characterIndexOfUnit(`${HIGH}a`, 1), 1);
    assert.equal(characterIndexOfUnit(`${LOW}${HIGH}`, 1), 1);
  });
});

describe("LEFT, RIGHT, MID and REPLACE by characters", () => {
  it("takes whole pairs", () => {
    assert.equal(leftCharacters(MIXED, 4), "a😀b𐐨");
    assert.equal(rightCharacters(MIXED, 2), "𠀀d");
    assert.equal(midCharacters(MIXED, 3, 1), "𐐨");
    assert.equal(replaceCharacters(MIXED, 1, 2, "X"), "aX𐐨c𠀀d");
  });
  it("answers the whole text or nothing past either end", () => {
    assert.equal(leftCharacters(MIXED, 99), MIXED);
    assert.equal(rightCharacters(MIXED, 99), MIXED);
    assert.equal(leftCharacters(MIXED, 0), "");
    assert.equal(rightCharacters(MIXED, 0), "");
    assert.equal(midCharacters(MIXED, 7, 1), "");
    assert.equal(replaceCharacters(MIXED, 7, 3, "!"), `${MIXED}!`);
  });
  it("reads empty text as empty", () => {
    assert.equal(leftCharacters("", 3), "");
    assert.equal(rightCharacters("", 3), "");
    assert.equal(midCharacters("", 0, 3), "");
    assert.equal(replaceCharacters("", 0, 3, "x"), "x");
  });
  it("keeps a lone surrogate as one character", () => {
    assert.equal(leftCharacters(`${HIGH}ab`, 1), HIGH);
    assert.equal(rightCharacters(`ab${LOW}`, 2), `b${LOW}`);
  });
});

describe("caseMappedInsideBmp", () => {
  it("leaves characters outside the BMP as they are", () => {
    assert.equal(
      caseMappedInsideBmp("𐐨", (run) => run.toUpperCase()),
      "𐐨",
    );
    assert.equal(
      caseMappedInsideBmp("a𐐀b", (run) => run.toLowerCase()),
      "a𐐀b",
    );
  });
  it("maps the BMP text around them", () => {
    assert.equal(
      caseMappedInsideBmp("a😀ß", (run) => run.toUpperCase()),
      "A😀SS",
    );
    assert.equal(
      caseMappedInsideBmp("", (run) => run.toUpperCase()),
      "",
    );
    assert.equal(
      caseMappedInsideBmp(`${HIGH}a`, (run) => run.toUpperCase()),
      `${HIGH}A`,
    );
  });
});

describe("wildcard `?` matches one UTF-16 unit", () => {
  const matches = (pattern: string, text: string): boolean => wildcardMatcher(pattern, (value) => value)(text);
  it("takes two `?` for a pair", () => {
    assert.equal(matches("??", "😀"), true);
    assert.equal(matches("a??b", "a😀b"), true);
    assert.equal(matches("???", "x😀"), true);
  });
  it("does not take one `?` for a pair", () => {
    assert.equal(matches("?", "😀"), false);
    assert.equal(matches("a?b", "a😀b"), false);
    assert.equal(matches("??", "x😀"), false);
  });
  it("still matches a pair written in the pattern, and `*` over pairs", () => {
    assert.equal(matches("a😀*", "a😀😀b"), true);
    assert.equal(matches("*?b", "😀b"), true);
  });
});

// Every result against the same rule written over Array.from, on generated strings mixing ASCII, BMP
// CJK, pairs and lone surrogates.
describe("generated strings agree with an Array.from reading", () => {
  const PIECES = ["a", "Z", "日", "😀", "𠀀", HIGH, LOW, COMBINING_ACUTE];
  const SEED = 20261206;
  const CASES = 2000;
  const MAX_PIECES = 8;
  const MULTIPLIER = 1103515245;
  const INCREMENT = 12345;
  const MODULUS = 2 ** 31;
  const generator = (seed: number): (() => number) => {
    const state = { value: seed };
    return () => {
      state.value = (state.value * MULTIPLIER + INCREMENT) % MODULUS;
      return state.value / MODULUS;
    };
  };
  const random = generator(SEED);
  const below = (limit: number): number => Math.floor(random() * limit);
  const generated = (): string => Array.from({ length: below(MAX_PIECES + 1) }, () => PIECES[below(PIECES.length)] ?? "").join("");

  it(`holds for ${CASES} strings (seed ${SEED})`, () => {
    Array.from({ length: CASES }, generated).forEach((text) => {
      const characters = Array.from(text);
      const from = below(characters.length + 2);
      const count = below(characters.length + 2);
      const label = JSON.stringify({ text, from, count });
      assert.equal(characterLength(text), characters.length, label);
      assert.equal(leftCharacters(text, count), characters.slice(0, count).join(""), label);
      assert.equal(rightCharacters(text, count), characters.slice(Math.max(characters.length - count, 0)).join(""), label);
      assert.equal(midCharacters(text, from, count), characters.slice(from, from + count).join(""), label);
      assert.equal(replaceCharacters(text, from, count, "_"), [...characters.slice(0, from), "_", ...characters.slice(from + count)].join(""), label);
      const within = Math.min(from, characters.length);
      assert.equal(characterIndexOfUnit(text, unitOffsetOfCharacter(text, within)), within, label);
    });
  });
});
