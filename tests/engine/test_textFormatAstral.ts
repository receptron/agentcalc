// A format code holding a character outside the Basic Multilingual Plane (two UTF-16 units) reads it as the same
// kind of character inside the plane: an emoji as a symbol printed as it stands, an astral letter (𠮷) as a letter
// printed as text. Generated codes must answer alike with the astral character and with a two-unit stand-in of its
// kind in its place.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { textLetterRun } from "../../src/engine/formatCodeLetters.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const EMOJI = "😀";
const ASTRAL_LETTER = "𠮷";
const SEED = 213;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;
const MODULUS = 2 ** 31;
const CODES = 300;
const PIECES_MAX = 4;
const PIECES = [
  "0",
  "#",
  "0.00",
  ",",
  "%",
  "x",
  "aa",
  "a",
  "aaa",
  "yyyy",
  "mm",
  "dd",
  "hh",
  ":",
  "AM/PM",
  "漢",
  "⭐",
  " ",
  "-",
  "@",
  ";",
  "E+00",
  "/",
  "b",
  "Основной",
];
const VALUES = ["5", "-3.25", "45000.5", "0", '"txt"'];
// Each astral character beside two characters of its kind inside the plane.
const STAND_INS: [string, string][] = [
  [EMOJI, "⭐☆"],
  [ASTRAL_LETTER, "漢字"],
];

const text = (value: string, code: string): string => JSON.stringify(spilledBeside(`=TEXT(${value},"${code}")`, [[""]]));

describe("TEXT with a character outside the Basic Multilingual Plane in its format code", () => {
  it("prints letters after an emoji as text", () => {
    assert.equal(text("5", `${EMOJI}x`), `[["${EMOJI}x"]]`);
    assert.equal(text("5", `${EMOJI}aa`), `[["${EMOJI}aa"]]`);
    assert.equal(text("45000", `${EMOJI}aa`), `[["${EMOJI}aa"]]`);
  });

  it("prints an astral letter as text, as a letter inside the plane", () => {
    assert.equal(text("5", ASTRAL_LETTER), `[["${ASTRAL_LETTER}"]]`);
    assert.equal(text("5", `${ASTRAL_LETTER}x`), `[["${ASTRAL_LETTER}x"]]`);
    assert.equal(text("45000", `yyyy${ASTRAL_LETTER}`), `[["2023${ASTRAL_LETTER}"]]`);
  });

  it("counts a text letter run in UTF-16 units", () => {
    assert.equal(textLetterRun(ASTRAL_LETTER, 0), 2);
    assert.equal(textLetterRun(`a${ASTRAL_LETTER}`, 1), 2);
    assert.equal(textLetterRun(`${EMOJI}x`, 0), 0);
    assert.equal(textLetterRun(`${EMOJI}x`, 2), 1);
    assert.equal(textLetterRun("y", 0), 0);
    assert.equal(textLetterRun("", 0), 0);
  });

  it("answers alike with an astral character and with a two-unit stand-in of its kind", () => {
    const state = { seed: SEED };
    const indexOf = (count: number): number => {
      state.seed = (state.seed * MULTIPLIER + INCREMENT) % MODULUS;
      return Math.floor((state.seed / MODULUS) * count);
    };
    Array.from({ length: CODES }).forEach(() => {
      const value = VALUES[indexOf(VALUES.length)] ?? "0";
      const code = Array.from({ length: 1 + indexOf(PIECES_MAX) }, () => PIECES[indexOf(PIECES.length)] ?? "").join("");
      const at = indexOf(code.length + 1);
      const [mark, standIn] = STAND_INS[indexOf(STAND_INS.length)] ?? [EMOJI, "⭐☆"];
      const withMark = `${code.slice(0, at)}${mark}${code.slice(at)}`;
      const withStandIn = `${code.slice(0, at)}${standIn}${code.slice(at)}`;
      assert.equal(text(value, withMark), text(value, withStandIn).replaceAll(standIn, mark), `TEXT(${value},"${withMark}")`);
    });
  });
});
