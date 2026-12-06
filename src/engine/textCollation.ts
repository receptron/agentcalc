/**
 * Comparing text the way Excel sorts it, without depending on the runtime's ICU: the browser
 * and the server both calculate a sheet, and a collation that varies with the ICU build could
 * answer one comparison two ways. Case is ignored and accents count, as in Intl.Collator("en",
 * { sensitivity: "accent" }), whose order on ASCII this reproduces. As in Excel, width, hiragana
 * against katakana, small kana and compatibility forms (①, ², ĳ) are folded too. Japanese text
 * compares as Mac Excel's ja-JP does: marks as the kana they stand for, kanji in JIS order.
 */
import { expandedKanaMarks } from "./kanaMarks";
import { scriptOrderWeight } from "./scriptOrder";
import { foldedKana, isIgnoredControl } from "./textFold";

// ICU's English order for printable ASCII with letters folded to lower case: punctuation and
// symbols, then digits, then letters. Measured from Intl.Collator("en").
const ASCII_ORDER = "\t\n\u000b\u000c\r _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789abcdefghijklmnopqrstuvwxyz";
const AFTER_ASCII = ASCII_ORDER.length;
const SOFT_HYPHEN = 0xad;
const ZERO_WIDTH_SPACE = 0x200b;

/** The controls not in the table, the soft hyphen and the zero-width space: Excel ignores them
 *  inside a text. */
function isIgnorable(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return isIgnoredControl(character) || code === SOFT_HYPHEN || code === ZERO_WIDTH_SPACE;
}
const COMBINING_MARK = /^[\u0300-\u036f\u3099\u309a]$/u;

// ICU's English order for the combining marks U+0300–U+0362, as measured from Intl.Collator("en"):
// one entry per rank, marks that compare equal sharing an entry. The first rank (U+034F, the
// grapheme joiner) is ignorable. An accent compares by these ranks, not by code point, so á
// sorts before à as it does there.
const MARK_RANKS: readonly string[] = [
  "34f",
  "332",
  "313 343",
  "314",
  "301 341",
  "300 340",
  "306",
  "302",
  "30c",
  "30a",
  "342",
  "308",
  "344",
  "30b",
  "303",
  "307",
  "338",
  "327",
  "328",
  "304",
  "30d 30e 312 315 31a 33d 33e 33f 346 34a 34b 34c 350 351 352 357 35b 35d 35e",
  "316 317 318 319 31c 31d 31e 31f 320 329 32a 32b 32c 32f 333 33a 33b 33c 347 348 349 34d 34e 353 354 355 356 359 35a 35c 35f 362",
  "336 337",
  "335",
  "305",
  "309",
  "30f",
  "310",
  "311",
  "31b",
  "321",
  "322",
  "323",
  "324",
  "325",
  "326",
  "32d",
  "32e",
  "330",
  "331",
  "334",
  "339",
  "345",
  "358",
  "360",
  "361",
  // The kana voiced and semi-voiced marks, after the Latin accents as in ICU's Japanese order:
  // ガ is カ with an accent, so ﾃｰﾀ sorts before デー by its letters first.
  "3099",
  "309a",
];
const IGNORABLE_MARK_RANK = 0;
// U+0363–U+036F are small letters written above another; ICU weighs each as the letter itself.
const SUPERSCRIPT_LETTERS = "aeioucdhmrtvx";
const FIRST_SUPERSCRIPT_LETTER = 0x363;
const asLetter = (character: string): string => SUPERSCRIPT_LETTERS.charAt((character.codePointAt(0) ?? 0) - FIRST_SUPERSCRIPT_LETTER) || character;
const MARK_RANK = new Map<string, number>(
  MARK_RANKS.flatMap((group, rank) => group.split(" ").map((hex): [string, number] => [String.fromCodePoint(Number.parseInt(hex, 16)), rank])),
);

interface CollationKey {
  /** One weight per character: its base letter's place, accents and case removed. */
  readonly primary: readonly number[];
  /** The ranks of each character's accents, compared only when every primary weight ties. */
  readonly accents: readonly (readonly number[])[];
}

interface KeyBuilder {
  primary: number[];
  accents: number[][];
}

// A long-vowel or iteration mark that stands for no kana (kanaMarks.ts) sorts after the other symbols
// and before every kana (`"ｶｰ"<"カー"`), the iteration mark first as in ICU's Japanese order, so
// both weigh just under the first katakana.
const FIRST_KATAKANA = 0x30a1;
const BEFORE_KANA = new Map([
  ["ヽ", AFTER_ASCII + FIRST_KATAKANA - 0.75],
  ["ー", AFTER_ASCII + FIRST_KATAKANA - 0.5],
]);
// A run of ignorable characters that ends a text still counts, as one unit that sorts before every
// character: `"a"&UNICHAR(1)` is greater than "a" and less than "ab".
const TRAILING_IGNORABLE_WEIGHT = -1;

function characterWeight(base: string): number {
  const place = ASCII_ORDER.indexOf(base);
  if (place >= 0) return place;
  // Anything outside the table sorts after it, in the script order of scriptOrder.ts.
  return BEFORE_KANA.get(base) ?? AFTER_ASCII + scriptOrderWeight(base);
}

const EXPANDED = new Map([
  ["ß", "ss"],
  ["ς", "σ"],
]);

/** A base character as Excel compares it: lower case, hiragana as katakana, small kana as large,
 *  ß as ss and the final sigma as σ. One character may become two. */
function foldedBase(character: string): string {
  const kana = foldedKana(character.toLowerCase());
  return EXPANDED.get(kana) ?? kana;
}

// Lookups and sorts compare the same texts over and over; a key depends on its text alone, so it
// is made once. The cache is emptied when full, which bounds its memory.
const MAX_REMEMBERED_KEYS = 50_000;
const rememberedKeys = new Map<string, CollationKey>();

function collationKey(text: string): CollationKey {
  const remembered = rememberedKeys.get(text);
  if (remembered !== undefined) return remembered;
  if (rememberedKeys.size >= MAX_REMEMBERED_KEYS) rememberedKeys.clear();
  const made = madeCollationKey(text);
  rememberedKeys.set(text, made);
  return made;
}

/** One decomposed character added to the key: a combining mark to the accents of the base before
 *  it, any other character as the base characters it folds to. */
function addCharacter(key: KeyBuilder, character: string): void {
  const accentsSoFar = key.accents.at(-1);
  if (COMBINING_MARK.test(character) && accentsSoFar !== undefined) {
    const rank = MARK_RANK.get(character) ?? IGNORABLE_MARK_RANK;
    if (rank !== IGNORABLE_MARK_RANK) accentsSoFar.push(rank);
    return;
  }
  Array.from(foldedBase(character)).forEach((base) => {
    key.primary.push(characterWeight(base));
    key.accents.push([]);
  });
}

function madeCollationKey(text: string): CollationKey {
  // The whole text is decomposed first, compatibility forms included, so a composed é and an e
  // followed by U+0301 are the same base letter and accent, and ｶﾞ is ガ.
  const key: KeyBuilder = { primary: [], accents: [] };
  const characters = Array.from(expandedKanaMarks(text).normalize("NFKD"));
  characters
    .filter((character) => !isIgnorable(character))
    .map(asLetter)
    .forEach((character) => addCharacter(key, character));
  const last = characters.at(-1);
  if (last !== undefined && isIgnorable(last)) {
    key.primary.push(TRAILING_IGNORABLE_WEIGHT);
    key.accents.push([]);
  }
  return key;
}

function compareSequences<T extends number | string>(left: readonly T[], right: readonly T[]): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const [a, b] = [left[index], right[index]];
    if (a !== undefined && b !== undefined && a !== b) return a < b ? -1 : 1;
  }
  return left.length - right.length;
}

/** Character by character, the first that differs in its accents decides. Called once the primary weights tie, so both hold one entry per character. */
function compareAccents(left: readonly (readonly number[])[], right: readonly (readonly number[])[]): number {
  return left.reduce((decided, accents, index) => decided || compareSequences(accents, right[index] ?? []), 0);
}

/** A string two texts share exactly when compareText finds them equal, to group equal texts by. */
export const collationIdentity = (text: string): string => JSON.stringify(collationKey(text));

/** Negative, zero or positive as `left` sorts before, with or after `right`. */
export function compareText(left: string, right: string): number {
  const [leftKey, rightKey] = [collationKey(left), collationKey(right)];
  return compareSequences(leftKey.primary, rightKey.primary) || compareAccents(leftKey.accents, rightKey.accents);
}
