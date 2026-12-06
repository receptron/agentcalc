// CHAR and CODE past Windows-1252 number characters by JIS X 0208, as ja-JP Excel does (`CODE("あ")` is
// 9250). The table is checked cell by cell against Python's euc_jp codec (fixtures/jis-x0208-rows.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { characterOfCode, codeOfFirstCharacter } from "../../src/engine/functions/text-characters-math.ts";
import { jisTableFrom } from "../../src/engine/jisX0208.ts";
import { jisTable } from "../../src/engine/jisX0208Runtime.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const UNKNOWN = 95;
const QUESTION_MARK = 63;
const LAST_CODE_POINT = 0x10ffff;
const LAST_SINGLE_BYTE = 255;
const JIS_OFFSET = 0x20;
const BYTE_SIZE = 256;
const EUC_OFFSET = 0xa0;
const UNASSIGNED = " ";

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/jis-x0208-rows.json", import.meta.url), "utf8"));
const rows: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "rows") : undefined;
const isRowTable = (value: unknown): value is Record<string, string> =>
  typeof value === "object" && value !== null && Object.values(value).every((row) => typeof row === "string");
assert.ok(isRowTable(rows), "jis-x0208-rows.json holds rows");

const jisCode = (row: number, cell: number): number => (row + JIS_OFFSET) * BYTE_SIZE + cell + JIS_OFFSET;
const expectedCells: [number, string][] = Object.entries(rows).flatMap(([row, characters]) =>
  [...characters].flatMap((character, index): [number, string][] => (character === UNASSIGNED ? [] : [[jisCode(Number(row), index + 1), character]])),
);

describe("the JIS X 0208 table (runtime EUC-JP decoder)", () => {
  it("holds exactly the cells Python's euc_jp codec gives, with their standard characters", () => {
    const table = jisTable();
    assert.equal(table.characterOfCode.size, expectedCells.length);
    expectedCells.forEach(([code, character]) => assert.equal(table.characterOfCode.get(code), character, `cell ${code}`));
  });

  it("CHAR(CODE(c)) is c for every JIS X 0208 character, and CODE is its JIS code unless Windows-1252 numbers it", () => {
    expectedCells.forEach(([code, character]) => {
      const answered = codeOfFirstCharacter(character);
      assert.equal(characterOfCode(typeof answered === "number" ? answered : 0), character, character);
      if (typeof answered === "number" && answered > LAST_SINGLE_BYTE) assert.equal(answered, code, character);
    });
  });
});

describe("CHAR / CODE by JIS X 0208", () => {
  it("numbers kana, kanji and full-width forms, and reads the first character", () => {
    assert.equal(codeOfFirstCharacter("あいう"), 9250);
    assert.equal(codeOfFirstCharacter("漢"), 13377);
    assert.equal(codeOfFirstCharacter("Ａ"), 9025);
    assert.equal(characterOfCode(9250), "あ");
    assert.equal(characterOfCode(9250.9), "あ");
  });

  it("keeps Windows-1252's code for a character both tables hold", () => {
    assert.equal(codeOfFirstCharacter("±"), 177);
    assert.equal(codeOfFirstCharacter("§"), 167);
    assert.equal(characterOfCode(0x215e), "±");
  });

  it("reads Windows' variant of a cell as the standard character's code, and answers the standard one", () => {
    assert.equal(codeOfFirstCharacter("～"), 0x2141);
    assert.equal(codeOfFirstCharacter("〜"), 0x2141);
    assert.equal(characterOfCode(0x2141), "〜");
    assert.equal(codeOfFirstCharacter("－"), 0x215d);
  });

  it("gives no code to cp932's extensions, half-width katakana or other scripts", () => {
    ["①", "髙", "ｱ", "ﾞ", "한", "😀", "\u0080"].forEach((character) => assert.equal(codeOfFirstCharacter(character), UNKNOWN, character));
  });

  it("answers 95 for a lone surrogate and a character beyond the BMP, as Mac Excel answers", () => {
    ["\ud83d", "\ude00", "\ud83dA", "𠮷", "😀あ"].forEach((text) => assert.equal(codeOfFirstCharacter(text), UNKNOWN, JSON.stringify(text)));
  });

  it("answers 95 only for _ or a character neither table holds, and 63 only for ?", () => {
    const { codeOfCharacter } = jisTable();
    const singleByte = new Set(Array.from({ length: LAST_SINGLE_BYTE }, (_, i) => characterOfCode(i + 1)));
    Array.from({ length: LAST_CODE_POINT + 1 }, (_, point) => String.fromCodePoint(point)).forEach((character) => {
      const code = codeOfFirstCharacter(character);
      if (code === QUESTION_MARK) assert.equal(character, "?");
      if (code !== UNKNOWN || character === "_") return;
      assert.equal(codeOfCharacter.get(character), undefined, character);
      assert.ok(!singleByte.has(character), character);
    });
  });

  it("is #VALUE! for a number that is no JIS X 0208 character", () => {
    const rowThirteen = jisCode(13, 1);
    const unassigned = jisCode(2, 15);
    [256, 0x2120, 0x2121 - 1, rowThirteen, unassigned, 0x7f7f, 1e9, -9250, Number.NaN, Infinity].forEach((code) =>
      assert.equal(characterOfCode(code), VALUE_ERROR, String(code)),
    );
  });
});

describe("jisTableFrom", () => {
  const fixedDecoder =
    (cells: Readonly<Record<string, string>>) =>
    (bytes: Uint8Array): string | null =>
      cells[`${bytes[0]},${bytes[1]}`] ?? null;

  it("is empty when the decoder gives no character", () => {
    const table = jisTableFrom(() => null);
    assert.equal(table.characterOfCode.size, 0);
    assert.equal(table.codeOfCharacter.size, 0);
  });

  it("asks only JIS X 0208's own rows", () => {
    const asked: number[] = [];
    jisTableFrom((bytes) => {
      asked.push((bytes[0] ?? 0) - EUC_OFFSET);
      return null;
    });
    assert.ok(asked.every((row) => (row >= 1 && row <= 8) || (row >= 16 && row <= 84)));
    assert.ok(asked.includes(1) && asked.includes(8) && asked.includes(16) && asked.includes(84));
  });

  it("maps a variant to its standard character and reads both as the code", () => {
    const table = jisTableFrom(fixedDecoder({ [`${EUC_OFFSET + 1},${EUC_OFFSET + 33}`]: "～", [`${EUC_OFFSET + 4},${EUC_OFFSET + 2}`]: "あ" }));
    assert.equal(table.characterOfCode.get(0x2141), "〜");
    assert.equal(table.codeOfCharacter.get("～"), 0x2141);
    assert.equal(table.codeOfCharacter.get("〜"), 0x2141);
    assert.equal(table.codeOfCharacter.get("あ"), 9250);
    assert.equal(table.codeOfCharacter.get("∥"), undefined);
  });
});
