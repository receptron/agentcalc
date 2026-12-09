// A sheet name written bare in a formula that mixes ASCII with letters or digits of other scripts (#860):
// the reference ADDRESS writes reads back to its sheet. Rerun the generated part with BARE_SHEET_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bareSheetNameAt } from "../../src/engine/sheetReference.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { quotedSheetName } from "../../src/engine/sheetNameQuoting.ts";
import { calculateSheet, errorCodeOf, type SheetData } from "../../src/engine/index.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const OTHER_SHEET = "Sb";

/** The value `formula` answers on a sheet beside `OTHER_SHEET` and, when given, the sheet `name`. */
function answer(formula: string, name: string | null): unknown {
  const here: SheetData = { name: "Here", data: [[{ v: formula }]] };
  const other: SheetData = { name: OTHER_SHEET, data: [[{ v: "" }, { v: 11 }]] };
  const named: SheetData[] =
    name === null
      ? []
      : [
          {
            name,
            data: [
              [{ v: "" }, { v: 7 }, { v: 3 }],
              [{ v: "" }, { v: 2 }],
            ],
          },
        ];
  return calculateSheet(here, [here, other, ...named], { skipFormatting: true }).data[0]?.[0];
}

describe("a bare sheet name read whole", () => {
  it("is found where its `!` follows, or where it opens a 3-D span", () => {
    assert.equal(bareSheetNameAt("Z0日!B1", 0), "Z0日");
    assert.equal(bareSheetNameAt("1+TRUE0é!B1", 2), "TRUE0é");
    assert.equal(bareSheetNameAt("SUM(R0é:Sb!B1)", 4), "R0é");
    assert.equal(bareSheetNameAt("SUM(Sb:R0é!B1)", 7), "R0é");
    assert.equal(bareSheetNameAt("a.b_1!A1", 0), "a.b_1");
  });

  it("is none inside a longer name, before anything but `!`, or where no name starts", () => {
    assert.equal(bareSheetNameAt("Z0日!B1", 2), null);
    assert.equal(bareSheetNameAt("Z0日+1", 0), null);
    assert.equal(bareSheetNameAt("Z0日:B1", 0), null);
    assert.equal(bareSheetNameAt("A$1!B1", 0), null);
    assert.equal(bareSheetNameAt("1abc!B1", 0), null);
    assert.equal(bareSheetNameAt(".ab!B1", 0), null);
    assert.equal(bareSheetNameAt("'a'!B1", 0), null);
    assert.equal(bareSheetNameAt("", 0), null);
    assert.equal(bareSheetNameAt("Z0日!B1", 9), null);
  });

  it("is one word token, so its ASCII start is no cell", () => {
    assert.deepEqual(
      formulaTokens("Z0日!B1").map((token) => [token.kind, token.text]),
      [
        ["word", "Z0日"],
        ["other", "!"],
        ["word", "B1"],
      ],
    );
  });

  it("reads the sheet in a formula, and #REF! when there is no such sheet", () => {
    ["Z0日", "TRUE0é", "R0é", "Sheet日", "XFD0é"].forEach((name) => {
      assert.equal(answer(`=${name}!B1`, name), 7, name);
      assert.equal(answer(`=1+${name}!B1`, name), 8, name);
      assert.equal(answer(`=${name}!B1%`, name), 0.07, name);
      assert.equal(answer(`=SUM(${name}:${OTHER_SHEET}!B1)`, name), 18, name);
      assert.equal(errorCodeOf(answer(`=${name}!B1`, null)), "#REF!", name);
    });
  });
});

// Each generated name holds a letter or digit outside ASCII: the names whose bare form the reader used to cut.
const ASCII_PIECES = ["A", "r", "C", "K", "Z", "XFD", "XFE", "TRUE", "R", "SUM", "Sheet", "LOG10", "0", "1", "00", "1048577", "_", "."];
const OTHER_PIECES = ["é", "日", "Ａ", "١", "²", " ", "'", "-"];
const NON_ASCII_LETTER_OR_DIGIT = /(?![\0-\x7f])[\p{L}\p{N}]/u;
const OTHER_PIECE_SHARE = 0.5;
const NAME_COUNT = 200;
const MAX_PIECES = 4;
const seed = Number(process.env["BARE_SHEET_SEED"] ?? Date.now() % 1_000_000);

const generatedName = (random: Random): string =>
  Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => pick(random, random() < OTHER_PIECE_SHARE ? ASCII_PIECES : OTHER_PIECES)).join("");
const isSheetName = (name: string): boolean =>
  ![OTHER_SHEET, "Here"].includes(name) && !name.startsWith("'") && !name.endsWith("'") && name.trim() === name && NON_ASCII_LETTER_OR_DIGIT.test(name);

/** Formulas reading the sheet through `prefix` (a sheet name as written before `!`). */
const formulasThrough = (prefix: string): string[] => [
  `=${prefix}!$B$1`,
  `=1+${prefix}!B1`,
  `=SUM(${prefix}!B1:B2)`,
  `=${prefix}!B1%`,
  `=SUM(${OTHER_SHEET}:${prefix}!B1)`,
  `=SUM(${prefix}:${OTHER_SHEET}!B1)`,
  `=LET(x,${prefix}!B1,x*2)`,
];

describe(`generated sheet names (seed ${seed})`, () => {
  it("read back through the reference ADDRESS writes as through the quoted name, or as a missing sheet does", () => {
    const random = seededRandom(seed);
    const names = [...new Set(Array.from({ length: NAME_COUNT }, () => generatedName(random)))].filter(isSheetName);
    names.forEach((name) => {
      const written = quotedSheetName(name);
      const quoted = `'${name.replaceAll("'", "''")}'`;
      formulasThrough(written).forEach((formula, index) => {
        assert.deepEqual(answer(formula, name), answer(formulasThrough(quoted)[index] ?? "", name), `seed ${seed}: ${formula}`);
        assert.deepEqual(answer(formula, null), answer(formulasThrough("Nosuch")[index] ?? "", null), `seed ${seed}: ${formula}, no sheet`);
      });
    });
  });
});
