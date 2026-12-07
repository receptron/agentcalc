/**
 * ASC and DBCS: full-width ASCII, the ideographic space and katakana to their half-width forms, and
 * back. Hiragana, kanji and anything without the other width stay as they are. Pure.
 */

const FULL_WIDTH_OFFSET = 0xfee0;
const ASCII_FIRST = 0x21;
const ASCII_LAST = 0x7e;
const IDEOGRAPHIC_SPACE = "　";
const VOICED_MARK = "゙";
const SEMI_VOICED_MARK = "゚";
const HALF_VOICED = "ﾞ";
const HALF_SEMI_VOICED = "ﾟ";

/** Katakana and its punctuation, each above the half-width form at the same place below. */
const FULL_KATAKANA = Array.from(
  "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜",
);
const HALF_KATAKANA = Array.from("｡｢｣､･ｦｧｨｩｪｫｬｭｮｯｰｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝﾞﾟ");

const HALF_OF = new Map(FULL_KATAKANA.map((full, index) => [full, HALF_KATAKANA[index] ?? full]));
const FULL_OF = new Map(HALF_KATAKANA.map((half, index) => [half, FULL_KATAKANA[index] ?? half]));
const HALF_MARK = new Map([
  [VOICED_MARK, HALF_VOICED],
  [SEMI_VOICED_MARK, HALF_SEMI_VOICED],
]);
const COMBINING_MARK = new Map([
  [HALF_VOICED, VOICED_MARK],
  [HALF_SEMI_VOICED, SEMI_VOICED_MARK],
]);

const shifted = (character: string, offset: number): string => String.fromCodePoint((character.codePointAt(0) ?? 0) + offset);

const isAscii = (codePoint: number): boolean => codePoint >= ASCII_FIRST && codePoint <= ASCII_LAST;

// cp932 writes the half-width yen sign as byte 0x5C, which Unicode reads as the backslash.
const FULL_WIDTH_YEN = "￥";
const BACKSLASH = "\\";
/** The katakana rows whose voiced forms ASC halves; `ヴ`, `ヷ` and `ヺ` stay full-width. */
const VOICED_BASES = new Set(Array.from("カキクケコサシスセソタチツテトハヒフヘホ"));

/** A voiced katakana as its half-width base and mark (`ガ` → `ｶﾞ`), or null where ASC keeps it. */
function halfVoiced(base: string, mark: string): string | null {
  const half = HALF_OF.get(base);
  if (half === undefined) return null;
  if (mark === "") return half;
  return VOICED_BASES.has(base) ? half + (HALF_MARK.get(mark) ?? "") : null;
}

/** One character in half width, as ASC writes it. */
function halfWidth(character: string): string {
  if (character === IDEOGRAPHIC_SPACE) return " ";
  if (character === FULL_WIDTH_YEN) return BACKSLASH;
  const codePoint = (character.codePointAt(0) ?? 0) - FULL_WIDTH_OFFSET;
  if (isAscii(codePoint)) return String.fromCodePoint(codePoint);
  const [base = character, mark = ""] = Array.from(character.normalize("NFD"));
  return halfVoiced(base, mark) ?? character;
}

export const toHalfWidth = (text: string): string => Array.from(text, halfWidth).join("");

const FULL_WIDTH_FORM = /[\uff01-\uff5e\u3000]/;

/** `text` with only its full-width ASCII and ideographic spaces in half width, as Excel's ja-JP
 *  reading of a number, a date or a time sees them; katakana and everything else kept. */
export const halfWidthAscii = (text: string): string =>
  FULL_WIDTH_FORM.test(text) ? Array.from(text, (character) => (FULL_WIDTH_FORM.test(character) ? halfWidth(character) : character)).join("") : text;

/** One character in full width, as DBCS writes it. */
function fullWidth(character: string): string {
  if (character === " ") return IDEOGRAPHIC_SPACE;
  if (isAscii(character.codePointAt(0) ?? 0)) return shifted(character, FULL_WIDTH_OFFSET);
  return FULL_OF.get(character) ?? character;
}

/** A half-width katakana and the mark after it joined into one character where one exists (`ｶﾞ` → `ガ`). */
const joined = (base: string, mark: string): string | null => {
  const combined = (FULL_OF.get(base) ?? base) + (COMBINING_MARK.get(mark) ?? "");
  const composed = combined.normalize("NFC");
  return FULL_OF.has(base) && COMBINING_MARK.has(mark) && Array.from(composed).length === 1 ? composed : null;
};

export function toFullWidth(text: string): string {
  const characters = Array.from(text);
  const written: string[] = [];
  characters.reduce((skipNext, character, index) => {
    if (skipNext) return false;
    const pair = joined(character, characters[index + 1] ?? "");
    written.push(pair ?? fullWidth(character));
    return pair !== null;
  }, false);
  return written.join("");
}
