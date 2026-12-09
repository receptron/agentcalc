// A formula's sheet prefixes rewritten as Excel rewrites them when a sheet is renamed or deleted
// (https://support.microsoft.com/en-us/office/create-a-reference-to-the-same-cell-range-on-multiple-worksheets-c906ba6f-5f68-45df-8e6c-ab14262dfb02
// for what deleting an end of a 3-D span does). Rerun the generated part with SHEET_EDIT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withSheetChange, type SheetChange } from "../../src/engine/sheetReferenceEdit.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { prefixAt } from "../../src/engine/formulaReferenceSpans.ts";
import { sheetNameMatching } from "../../src/engine/sheetNames.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SHEETS = ["Jan", "Feb", "Mar", "My data", "Data"];

type Case = [formula: string, change: SheetChange, expected: string];

const check = (cases: Case[]): void =>
  cases.forEach(([formula, change, expected]) => assert.equal(withSheetChange(formula, SHEETS, change), expected, `${formula} ${JSON.stringify(change)}`));

const rename = (sheet: string, to: string): SheetChange => ({ kind: "rename", sheet, to });
const remove = (sheet: string): SheetChange => ({ kind: "delete", sheet });

describe("withSheetChange, rename", () => {
  it("writes the new name wherever the old one is named, in any case and quoted or not", () => {
    check([
      ["=Jan!A1", rename("Jan", "Q1x"), "=Q1x!A1"],
      ["=jan!A1+JAN!$B$2", rename("Jan", "Sales"), "=Sales!A1+Sales!$B$2"],
      ["='Jan'!A1", rename("Jan", "Sales"), "=Sales!A1"],
      ["=SUM('My data'!A1:B2)", rename("My data", "Totals"), "=SUM(Totals!A1:B2)"],
      ["=SUM(Jan!A:A)+SUM(Jan!1:2)", rename("Jan", "Sales"), "=SUM(Sales!A:A)+SUM(Sales!1:2)"],
      ["=Jan!A1:Jan!B2", rename("Jan", "Sales"), "=Sales!A1:Sales!B2"],
    ]);
  });

  it("quotes the new name where Excel needs quotes", () => {
    check([
      ["=Jan!A1", rename("Jan", "Q 1"), "='Q 1'!A1"],
      ["=Jan!A1", rename("Jan", "A1"), "='A1'!A1"],
      ["=Jan!A1", rename("Jan", "It's"), "='It''s'!A1"],
      ["=Jan!A1", rename("Jan", "TRUE"), "='TRUE'!A1"],
      ["=Jan!A1", rename("Jan", "R1C1"), "='R1C1'!A1"],
      ["=Jan!A1", rename("Jan", "売上"), "=売上!A1"],
    ]);
  });

  it("renames either end of a 3-D span, quoting the span whole", () => {
    check([
      ["=SUM(Jan:Mar!A1)", rename("Jan", "Q1x"), "=SUM(Q1x:Mar!A1)"],
      ["=SUM(Jan:Mar!A1)", rename("Mar", "Q 3"), "=SUM('Jan:Q 3'!A1)"],
      ["=SUM('Jan:My data'!A1)", rename("My data", "Totals"), "=SUM(Jan:Totals!A1)"],
      ["=SUM(Jan:Mar!A1)", rename("Feb", "Q2x"), "=SUM(Jan:Mar!A1)"],
    ]);
  });

  it("leaves text in quotes, other sheets and unprefixed references alone", () => {
    check([
      ['=INDIRECT("Jan!A1")&Jan!A1', rename("Jan", "Sales"), '=INDIRECT("Jan!A1")&Sales!A1'],
      ["=Feb!A1+A1+Jane!A1", rename("Jan", "Sales"), "=Feb!A1+A1+Jane!A1"],
      ["=JAN(1)", rename("Jan", "Sales"), "=JAN(1)"],
      ["=[1]Jan!A1+SUM([1]Jan!A1:B2)+[Book.xlsx]Jan!Total", rename("Jan", "Sales"), "=[1]Jan!A1+SUM([1]Jan!A1:B2)+[Book.xlsx]Jan!Total"],
      ["=SUM(Table1[Jan])+Jan!A1", rename("Jan", "Sales"), "=SUM(Table1[Jan])+Sales!A1"],
    ]);
  });
});

describe("withSheetChange, delete", () => {
  it("turns a reference to the deleted sheet into #REF!, whichever end names it", () => {
    check([
      ["=Jan!A1+1", remove("Jan"), "=#REF!+1"],
      ["=SUM('My data'!A1:B2)", remove("My data"), "=SUM(#REF!)"],
      ["=SUM(A1:Jan!B2)", remove("Jan"), "=SUM(#REF!)"],
      ["=SUM(Feb!A1:Jan!B2)", remove("Jan"), "=SUM(#REF!)"],
      ["=Jan!Total+Jan!#REF!", remove("Jan"), "=#REF!+#REF!"],
      ["=SUM(Jan!A1#)+Jan!A1:B2#+Jan!Total#", remove("Jan"), "=SUM(#REF!)+#REF!+#REF!"],
      ["=Feb!A1#", remove("Jan"), "=Feb!A1#"],
      ["=Feb!A1+A1", remove("Jan"), "=Feb!A1+A1"],
      ["=[1]Jan!A1+[1]Jan!Total+Jan!A1", remove("Jan"), "=[1]Jan!A1+[1]Jan!Total+#REF!"],
    ]);
  });

  it("narrows a 3-D span through the deleted sheet: an end moves inward, a middle sheet changes nothing", () => {
    check([
      ["=SUM(Jan:Mar!A1)", remove("Jan"), "=SUM(Feb:Mar!A1)"],
      ["=SUM(Jan:Mar!A1)", remove("Mar"), "=SUM(Jan:Feb!A1)"],
      ["=SUM(Jan:Mar!A1)", remove("Feb"), "=SUM(Jan:Mar!A1)"],
      ["=SUM(Mar:Jan!A1)", remove("Mar"), "=SUM(Feb:Jan!A1)"],
      ["=SUM(Jan:Feb!A1)", remove("Jan"), "=SUM(Feb!A1)"],
      ["=SUM(Jan:Jan!A1)", remove("Jan"), "=SUM(#REF!)"],
      ["=SUM('Mar:My data'!A1)", remove("My data"), "=SUM(Mar!A1)"],
    ]);
  });

  it("leaves a span naming a sheet the workbook does not have alone", () => {
    check([["=SUM(Jan:Nope!A1)", remove("Jan"), "=SUM(Jan:Nope!A1)"]]);
  });
});

/** The workbook sheets a formula's prefixes name. */
function namedSheets(formula: string): (string | null)[] {
  const tokens = formulaTokens(formula);
  return tokens.flatMap((_, index) => prefixAt(tokens, index)?.sheets.map((name) => sheetNameMatching(SHEETS_AFTER_RENAME, name)) ?? []);
}

const SHEETS_AFTER_RENAME = [...SHEETS, "Sales", "Q 1", "It's"];
const WRITTEN_NAMES: Readonly<Record<string, readonly string[]>> = {
  Jan: ["Jan", "jan", "'Jan'", "JAN"],
  Feb: ["Feb", "'Feb'"],
  Mar: ["Mar"],
  "My data": ["'My data'", "'MY DATA'"],
  Data: ["Data", "'data'"],
};

function randomReference(random: Random): string {
  const sheet = (): string => pick(random, WRITTEN_NAMES[pick(random, SHEETS)] ?? []);
  const cell = (): string => `${pick(random, ["A", "B", "$C"])}${1 + Math.floor(random() * 9)}`;
  const shapes = [
    () => `${sheet()}!${cell()}`,
    () => `SUM(${sheet()}!${cell()}:${cell()})`,
    () => `SUM(${pick(random, ["Jan", "Feb"])}:${pick(random, ["Mar", "Data"])}!${cell()})`,
    cell,
    () => `"${sheet()}!A1"`,
  ];
  return pick(random, shapes)();
}

const randomFormula = (random: Random): string => `=${Array.from({ length: 1 + Math.floor(random() * 4) }, () => randomReference(random)).join("+")}`;

const ROUNDS = 400;
const baseSeed = Number(process.env["SHEET_EDIT_SEED"] ?? Date.now() % 1_000_000);

describe(`withSheetChange over generated formulas (seed ${baseSeed})`, () => {
  it("after a rename, no prefix names the old sheet, and renaming back names every sheet as before", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const formula = randomFormula(random);
      const [sheet, to] = [pick(random, SHEETS), pick(random, ["Sales", "Q 1", "It's"])];
      const renamed = withSheetChange(formula, SHEETS, rename(sheet, to));
      assert.ok(!namedSheets(renamed).includes(sheet), `${formula} → ${renamed}`);
      const back = withSheetChange(renamed, SHEETS_AFTER_RENAME, rename(to, sheet));
      assert.deepEqual(namedSheets(back), namedSheets(formula), `${formula} → ${renamed} → ${back}`);
    });
  });

  it("after a delete, no prefix names the deleted sheet, and a formula that never named it is unchanged", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: ROUNDS }).forEach(() => {
      const formula = randomFormula(random);
      const sheet = pick(random, SHEETS);
      const after = withSheetChange(formula, SHEETS, remove(sheet));
      assert.ok(!namedSheets(after).includes(sheet), `${formula} → ${after}`);
      if (!namedSheets(formula).includes(sheet)) assert.equal(after, formula);
    });
  });
});
