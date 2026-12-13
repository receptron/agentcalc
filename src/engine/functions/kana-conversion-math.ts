/**
 * Hiragana and katakana, converted as jaconv 0.5.0's kata2hira and hira2kata convert them: each kana of
 * its tables (ぁ–ゖ with ゝ and ゞ, and ァ–ヶ with ヽ and ヾ) moves to the other script, the same place in the
 * Unicode block. ヷ, ヸ, ヹ, ヺ, ヿ, ゟ and half-width katakana have no counterpart there and are kept.
 */

const HIRAGANA_TO_KATAKANA = 0x60;
const FIRST_HIRAGANA = 0x3041;
const LAST_HIRAGANA = 0x3096;
const HIRAGANA_ITERATION_MARKS = [0x309d, 0x309e];

const isPairedHiragana = (code: number): boolean => (code >= FIRST_HIRAGANA && code <= LAST_HIRAGANA) || HIRAGANA_ITERATION_MARKS.includes(code);
const isPairedKatakana = (code: number): boolean => isPairedHiragana(code - HIRAGANA_TO_KATAKANA);

/** Each character of `text` that `paired` accepts moved by `shift` code points; any other kept. */
const shifted = (text: string, paired: (code: number) => boolean, shift: number): string =>
  Array.from(text, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return paired(code) ? String.fromCodePoint(code + shift) : character;
  }).join("");

/** KATAKANA: hiragana as full-width katakana, as jaconv.hira2kata. */
export const toKatakana = (text: string): string => shifted(text, isPairedHiragana, HIRAGANA_TO_KATAKANA);

/** HIRAGANA: full-width katakana as hiragana, as jaconv.kata2hira. */
export const toHiragana = (text: string): string => shifted(text, isPairedKatakana, -HIRAGANA_TO_KATAKANA);
