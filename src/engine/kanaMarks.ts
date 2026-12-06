/**
 * The long-vowel mark and the iteration marks read as the kana they stand for, as ICU's Japanese
 * tailoring (which Mac Excel's ja-JP comparison follows) reads them: `ー` after a kana is that kana's
 * vowel (`かー` is `かア`), `ゝ`/`ヽ` after a kana of its script repeats that kana unvoiced and
 * `ゞ`/`ヾ` voiced (`かゞ` is `かガ`). Anywhere else, and the half-width `ｰ` always, a mark stays
 * itself. A mark becomes one character, or a kana and a combining voiced mark where no voiced kana
 * composes (`がゞ` is `がガ` with a second voiced mark). Pure.
 */

const PROLONGED_SOUND_MARK = "ー";
const VOICED_MARK = "゙";
const SEMI_VOICED_MARK = "゚";
const HIRAGANA_TO_KATAKANA = 0x60;
const FIRST_HIRAGANA = 0x3041;
const LAST_HIRAGANA = 0x3096;
const FIRST_KATAKANA = 0x30a1;
const LAST_KATAKANA = 0x30fa;
const FIRST_HALF_WIDTH_KANA = 0xff66;
const LAST_HALF_WIDTH_KANA = 0xff9d;
const HALF_WIDTH_PROLONGED_MARK = 0xff70;

type KanaScript = "hiragana" | "katakana";

interface IterationMark {
  readonly repeats: KanaScript;
  readonly voiced: boolean;
}

const ITERATION_MARKS: ReadonlyMap<string, IterationMark> = new Map([
  ["ゝ", { repeats: "hiragana", voiced: false }],
  ["ゞ", { repeats: "hiragana", voiced: true }],
  ["ヽ", { repeats: "katakana", voiced: false }],
  ["ヾ", { repeats: "katakana", voiced: true }],
]);

// The unvoiced katakana of each vowel, measured from Intl.Collator("ja"): `カー` equals `カア`.
const VOWEL_OF: ReadonlyMap<string, string> = new Map(
  ["アァアカサタナハマャヤラヮワヵ", "イィイキシチニヒミリヰ", "ウゥウクスッツヌフムュユル", "エェエケセテネヘメレヱヶ", "オォオコソトノホモョヨロヲ"].flatMap(
    (row) => {
      const [vowel = "", ...members] = Array.from(row);
      return members.map((member): [string, string] => [member, vowel]);
    },
  ),
);

// ICU's tailoring repeats these two voiced (`がゝ` is `がが`, recorded as greater than `がか`), every
// other voiced kana unvoiced (`ぎゝ` is `ぎき`).
const REPEATED_VOICED = new Set(["ガ", "ゲ"]);

/** The script of a kana letter, or null for anything else (the half-width `ｰ` included). */
function kanaScript(character: string): KanaScript | null {
  const code = character.codePointAt(0) ?? 0;
  if (code >= FIRST_HIRAGANA && code <= LAST_HIRAGANA) return "hiragana";
  if (code >= FIRST_KATAKANA && code <= LAST_KATAKANA) return "katakana";
  const isHalfWidthKana = code >= FIRST_HALF_WIDTH_KANA && code <= LAST_HALF_WIDTH_KANA && code !== HALF_WIDTH_PROLONGED_MARK;
  return isHalfWidthKana ? "katakana" : null;
}

/** A kana letter as a full-width katakana: hiragana shifted, half-width widened. */
function asKatakana(kana: string): string {
  const wide = kana.normalize("NFKC");
  const code = wide.codePointAt(0) ?? 0;
  return code <= LAST_HIRAGANA ? String.fromCodePoint(code + HIRAGANA_TO_KATAKANA) : wide;
}

/** The kana without its voiced or semi-voiced mark (`ガ` is `カ`, `パ` is `ハ`, `ヴ` is `ウ`). */
function unvoiced(katakana: string): string {
  const [base = katakana, mark] = Array.from(katakana.normalize("NFD"));
  return mark === VOICED_MARK || mark === SEMI_VOICED_MARK ? base : katakana;
}

// Each small katakana and the large one it is read as.
const LARGE_KANA = new Map(
  Array.from("ァアィイゥウェエォオッツャヤュユョヨヮワヵカヶケ".match(/../gu) ?? [], (pair): [string, string] => [pair.charAt(0), pair.charAt(1)]),
);

/** A small katakana as the large one (`ァ` is `ア`); any other character as it is. */
export const largeKana = (katakana: string): string => LARGE_KANA.get(katakana) ?? katakana;

/** The kana, large, with a voiced mark: composed where it can be (`ヵ` gives `ガ`), else followed by the mark. */
const voiced = (katakana: string): string => (largeKana(katakana) + VOICED_MARK).normalize("NFC");

/** The kana an iteration mark stands for after `previous`, or null where it stays itself. */
function iterated(mark: IterationMark, previous: string): string | null {
  if (kanaScript(previous) !== mark.repeats) return null;
  const katakana = asKatakana(previous);
  const repeated = REPEATED_VOICED.has(katakana) ? katakana : unvoiced(katakana);
  return mark.voiced ? voiced(repeated) : repeated;
}

/** The vowel `ー` stands for after `previous`, or null where it stays itself (after `ン`, say). */
function prolonged(previous: string): string | null {
  if (kanaScript(previous) === null) return null;
  return VOWEL_OF.get(unvoiced(asKatakana(previous))) ?? null;
}

function readMark(character: string, previous: string | undefined): string {
  if (previous === undefined) return character;
  const mark = ITERATION_MARKS.get(character);
  if (mark !== undefined) return iterated(mark, previous) ?? character;
  return character === PROLONGED_SOUND_MARK ? (prolonged(previous) ?? character) : character;
}

/** The composed text with each mark after a kana read as the kana it stands for. */
export function expandedKanaMarks(text: string): string {
  const characters = Array.from(text.normalize("NFC"));
  return characters.map((character, index) => readMark(character, characters[index - 1])).join("");
}
