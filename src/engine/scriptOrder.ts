/**
 * Where a character outside the ASCII table sorts, as ICU's Japanese tailoring (which Mac Excel's
 * ja-JP comparison follows) orders scripts: Latin, kana and the common characters first, then the
 * kanji (the unified ideographs), then every other script (Greek, Cyrillic, Hangul, …). Within the first and last groups the
 * code point decides. Kanji of JIS X 0208 come first in JIS order (`亜` before `一`), the rest after
 * them by code point. Pure.
 */

const CODE_POINTS = 0x110000;
const KANJI_GROUP = CODE_POINTS;
const OTHER_SCRIPTS_GROUP = 3 * CODE_POINTS;
const IS_KANJI = /^\p{Unified_Ideograph}$/u;
// The Han characters that are not ideographs (々, 〆, 〇) sort with the common characters.
const SORTS_FIRST = /^[\p{Script=Common}\p{Script=Inherited}\p{Script=Latin}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]$/u;

// EUC-JP writes JIS X 0208 row r, cell c as the bytes 0xA0+r, 0xA0+c; the kanji are rows 16 to 84.
const EUC_OFFSET = 0xa0;
const FIRST_KANJI_ROW = 16;
const LAST_KANJI_ROW = 84;
const CELLS_PER_ROW = 94;

const rowBytes = (row: number): number[][] => Array.from({ length: CELLS_PER_ROW }, (_, cell) => [EUC_OFFSET + row, EUC_OFFSET + cell + 1]);

/** The character a byte pair decodes to, or null where it is none. */
function decodedPair(decoder: TextDecoder, bytes: number[]): string | null {
  try {
    return decoder.decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

/** Each JIS X 0208 kanji and its place in JIS order; empty where the runtime has no EUC-JP decoder. */
function jisKanjiRanks(): ReadonlyMap<string, number> {
  try {
    const decoder = new TextDecoder("euc-jp", { fatal: true });
    const rows = Array.from({ length: LAST_KANJI_ROW - FIRST_KANJI_ROW + 1 }, (_, offset) => FIRST_KANJI_ROW + offset);
    const kanji = rows.flatMap(rowBytes).map((bytes) => decodedPair(decoder, bytes));
    return new Map(kanji.filter((each): each is string => each !== null && IS_KANJI.test(each)).map((each, rank): [string, number] => [each, rank]));
  } catch {
    return new Map();
  }
}

const cache: { ranks?: ReadonlyMap<string, number> } = {};
const jisRanks = (): ReadonlyMap<string, number> => (cache.ranks ??= jisKanjiRanks());

/** A kanji's place among the kanji: its JIS rank, else after every JIS kanji by code point. */
function kanjiPlace(kanji: string, codePoint: number): number {
  const ranks = jisRanks();
  return ranks.get(kanji) ?? ranks.size + codePoint;
}

/** The weight of one character outside the ASCII table: larger sorts later. */
export function scriptOrderWeight(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0;
  if (IS_KANJI.test(character)) return KANJI_GROUP + kanjiPlace(character, codePoint);
  return SORTS_FIRST.test(character) ? codePoint : OTHER_SCRIPTS_GROUP + codePoint;
}
