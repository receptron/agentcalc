/**
 * Excel's UPPER, LOWER and PROPER: each UTF-16 unit of the BMP maps to one unit (the Unicode simple
 * case mapping, so `ß` and `ﬁ` stay), and a character outside the BMP stays as it is.
 */

const CAPITAL_SIGMA = "Σ";
const SMALL_SIGMA = "σ";
const FINAL_SIGMA = "ς";
const CAPITAL_SHARP_S = "ẞ";
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const WHITE_SPACE = /\s/u;
const LETTER = /\p{L}/u;
const WORD_CHARACTER = /[\p{L}\p{M}]/u;

const MKHEDRULI = { first: 0x10d0, last: 0x10ff };
const MTAVRULI = { first: 0x1c90, last: 0x1cbf };
const inRange = (code: number, range: { first: number; last: number }): boolean => code >= range.first && code <= range.last;

const ITERATED_SUBSCRIPT_RUNS = [0x1f80, 0x1f90, 0x1fa0];
const SUBSCRIPT_RUN_LENGTH = 8;
const SUBSCRIPT_CAPITAL_OFFSET = 8;

/** The simple uppercase of the units whose full uppercase is longer (`ᾀ` is `ἈΙ` in full, `ᾈ` simply). */
const SIMPLE_UPPER_OF_EXPANDING = new Map<string, string>([
  ...ITERATED_SUBSCRIPT_RUNS.flatMap((first) =>
    Array.from({ length: SUBSCRIPT_RUN_LENGTH }, (_, index): [string, string] => [
      String.fromCharCode(first + index),
      String.fromCharCode(first + index + SUBSCRIPT_CAPITAL_OFFSET),
    ]),
  ),
  ["ᾳ", "ᾼ"],
  ["ῃ", "ῌ"],
  ["ῳ", "ῼ"],
]);

/** The simple lowercase of the units whose full lowercase is longer. */
const SIMPLE_LOWER_OF_EXPANDING = new Map<string, string>([["İ", "i"]]);

/** UPPER drops the tonos of a Greek small letter, keeping a dialytika. */
const GREEK_UPPER_WITHOUT_TONOS = new Map<string, string>([
  ["ά", "Α"],
  ["έ", "Ε"],
  ["ή", "Η"],
  ["ί", "Ι"],
  ["ό", "Ο"],
  ["ύ", "Υ"],
  ["ώ", "Ω"],
  ["ΐ", "Ϊ"],
  ["ΰ", "Ϋ"],
]);

const isOneUnit = (text: string): boolean => text.length === 1;

/** One BMP unit raised by its simple mapping; Georgian Mkhedruli has no capital in Excel. */
function simpleUpperUnit(unit: string): string {
  if (inRange(unit.charCodeAt(0), MKHEDRULI)) return unit;
  const full = unit.toUpperCase();
  return isOneUnit(full) ? full : (SIMPLE_UPPER_OF_EXPANDING.get(unit) ?? unit);
}

/** One BMP unit lowered by its simple mapping; `ẞ` and Georgian Mtavruli have no small form in Excel. */
function simpleLowerUnit(unit: string): string {
  if (unit === CAPITAL_SHARP_S || inRange(unit.charCodeAt(0), MTAVRULI)) return unit;
  const full = unit.toLowerCase();
  return isOneUnit(full) ? full : (SIMPLE_LOWER_OF_EXPANDING.get(unit) ?? unit);
}

const isBmp = (character: string): boolean => isOneUnit(character);

const mappedInsideBmp = (character: string, map: (unit: string) => string): string => (isBmp(character) ? map(character) : character);

/** For each character, whether a letter or digit follows it before the next white space or the end:
 *  one pass from the right, so a long text of sigmas stays linear. */
function wordContinuesAfter(characters: readonly string[]): boolean[] {
  const continues = characters.map(() => false);
  characters.reduceRight((seen, character, index) => {
    continues[index] = seen;
    if (WHITE_SPACE.test(character)) return false;
    return seen || LETTER_OR_DIGIT.test(character);
  }, false);
  return continues;
}

/** A capital sigma is final when no letter or digit follows it before the next white space or the end. */
function loweredCharacters(characters: readonly string[]): string[] {
  const continues = wordContinuesAfter(characters);
  return characters.map((character, index) => {
    if (character !== CAPITAL_SIGMA) return mappedInsideBmp(character, simpleLowerUnit);
    return continues[index] ? SMALL_SIGMA : FINAL_SIGMA;
  });
}

const upperForUpper = (unit: string): string => GREEK_UPPER_WITHOUT_TONOS.get(unit) ?? simpleUpperUnit(unit);

export const excelUpper = (text: string): string => Array.from(text, (character) => mappedInsideBmp(character, upperForUpper)).join("");

export const excelLower = (text: string): string => loweredCharacters(Array.from(text)).join("");

/** PROPER: the text lowered, then each letter that starts a word raised (tonos kept). A letter starts a
 *  word at the start or after a character that is not a letter or a combining mark. */
export function excelProper(text: string): string {
  const characters = Array.from(text);
  const lowered = loweredCharacters(characters);
  return lowered
    .map((character, index) => {
      const previous = characters[index - 1];
      const startsWord = previous === undefined || !WORD_CHARACTER.test(previous);
      return startsWord && LETTER.test(characters[index] ?? "") ? mappedInsideBmp(character, simpleUpperUnit) : character;
    })
    .join("");
}
