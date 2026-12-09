// A database function's field and its criteria headers name a column as `=` compares text: case,
// width and kana folded. Expected answers are Mac Excel 365 ja-JP's (formulon's
// dfunc_kana_folding_probes golden). The generated check: labels that only change case, width or
// kana name each other both ways, and ASCII labels without control characters match exactly as
// they matched lower-cased. Rerun with DATABASE_LABEL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { sameLabel } from "../../src/engine/functions/database-math.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const FORMULA_COLUMN = 5;

/** What `formula` answers in F1 beside a database in A1:B3 (or A1:B4) and criteria in D1:D2. */
function answerBeside(database: StoredCellValue[][], criteria: [StoredCellValue, StoredCellValue], formula: string): CellValue {
  const data = database.map((row, index) => [...row, "", index < criteria.length ? (criteria[index] ?? "") : "", "", index === 0 ? formula : ""]);
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: data.map((row) => row.map((v) => ({ v }))) });
  return cellAt(sheet.data, 0, FORMULA_COLUMN);
}

const FRUIT_JA: StoredCellValue[][] = [
  ["フルーツ", "売上"],
  ["アップル", 100],
  ["アップル", 200],
  ["ばなな", 400],
];
const FRUIT_EN: StoredCellValue[][] = [
  ["Fruit", "Sales"],
  ["Apple", 100],
  ["Apple", 200],
];

describe("sameLabel", () => {
  it("matches labels equal as = finds them", () => {
    assert.ok(sameLabel("Sales", "ＳＡＬＥＳ"));
    assert.ok(sameLabel("sales", "SALES"));
    assert.ok(sameLabel("フルーツ", "ふるーつ"));
    assert.ok(sameLabel("ウリアゲ", "ｳﾘｱｹﾞ"));
    assert.ok(sameLabel(1, "１"));
    assert.ok(sameLabel(true, "true"));
  });

  it("keeps apart labels = keeps apart", () => {
    assert.ok(!sameLabel("フルーツ", "ﾌﾙｰﾂ"), "the half-width ｰ is no vowel");
    assert.ok(!sameLabel("Sales", "Sale"));
    assert.ok(!sameLabel("e", "é"));
    assert.ok(!sameLabel("ab", "a-b"));
    assert.ok(!sameLabel("", "a"));
    assert.ok(!sameLabel(1, "2"));
  });
});

describe("D-function labels as Mac Excel ja-JP reads them", () => {
  it("finds the field by a label differing in kana or width", () => {
    assert.equal(answerBeside(FRUIT_JA.slice(0, 3), ["フルーツ", "アップル"], '=DSUM(A1:B3,"ふるーつ",D1:D2)'), 0);
    assert.equal(answerBeside([["フルーツ", "ウリアゲ"], ...FRUIT_JA.slice(1, 3)], ["フルーツ", "アップル"], '=DSUM(A1:B3,"ｳﾘｱｹﾞ",D1:D2)'), 300);
    assert.equal(answerBeside(FRUIT_EN, ["Fruit", "Apple"], '=DSUM(A1:B3,"ＳＡＬＥＳ",D1:D2)'), 300);
    assert.equal(answerBeside(FRUIT_JA.slice(0, 3), ["フルーツ", "アップル"], '=DSUM(A1:B3,"ｳﾘｱｹﾞ",D1:D2)'), "#VALUE!");
  });

  it("names a column by a criteria header differing in kana or width", () => {
    assert.equal(answerBeside(FRUIT_JA, ["ふるーつ", "アップル"], '=DSUM(A1:B4,"売上",D1:D2)'), 300);
    assert.equal(answerBeside(FRUIT_EN, ["ＦＲＵＩＴ", "Apple"], '=DSUM(A1:B3,"Sales",D1:D2)'), 300);
    assert.equal(answerBeside(FRUIT_JA.slice(0, 3), ["ﾌﾙｰﾂ", "アップル"], '=DSUM(A1:B3,"売上",D1:D2)'), 0);
  });
});

const baseSeed = Number(process.env["DATABASE_LABEL_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 3000;
const MAX_LENGTH = 6;
const FORMS = [
  ["a", "A", "ａ", "Ａ"],
  ["s", "S", "ｓ"],
  ["1", "１"],
  [" ", "　"],
  ["ア", "あ", "ｱ"],
  ["ガ", "が", "ｶﾞ"],
  ["ル", "る", "ﾙ"],
  ["σ", "Σ", "ς"],
];
const ASCII = [..."aAbBzZ09 -_.,~?*'\"\t"];

describe(`generated labels (seed ${baseSeed})`, () => {
  it("names a label by any of its case, width and kana forms, both ways", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => pick(random, FORMS));
      const [label, name] = [rows.map((row) => pick(random, row)).join(""), rows.map((row) => pick(random, row)).join("")];
      assert.ok(sameLabel(label, name) && sameLabel(name, label), `seed ${baseSeed}: ${label} / ${name}`);
    });
  });

  it("matches ASCII labels as they match lower-cased", () => {
    const random = seededRandom(baseSeed);
    const text = (): string => Array.from({ length: Math.floor(random() * MAX_LENGTH) }, () => pick(random, ASCII)).join("");
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const label = text();
      const name = random() < 0.5 ? label.toUpperCase() : text();
      assert.equal(sameLabel(label, name), label.toLowerCase() === name.toLowerCase(), `seed ${baseSeed}: ${JSON.stringify([label, name])}`);
    });
  });
});
