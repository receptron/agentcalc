// TEXT's layout codes (#275): `_x`, colours, `[$sym-locale]`, the `@` text section and General.
// The generated check: writing a code's literals as quoted ones changes nothing it writes.
// Rerun with TEXTLAYOUT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { maskLiterals, plainCode, renderTextSection, restoreLiterals, splitFormatSections, splitTextSection } from "../../src/engine/formatSections.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const writtenLiterals = (code: string): string => {
  const { masked, literals } = maskLiterals(code);
  return restoreLiterals(masked, literals);
};

describe("layout literals", () => {
  it("writes _x as one space, a colour as nothing and [$sym-locale] as sym", () => {
    assert.equal(writtenLiterals("_)"), " ");
    assert.equal(writtenLiterals("[Red][BLUE][color56]"), "");
    assert.equal(writtenLiterals("[$€-407]"), "€");
    assert.equal(writtenLiterals("[$-409]"), "");
    assert.equal(writtenLiterals("[$USD]"), "USD");
    assert.equal(writtenLiterals('[$"$"-409]'), "$");
  });

  it("leaves any other bracket, and one never closed, as code", () => {
    assert.equal(maskLiterals("[>=100]").literals.length, 0);
    assert.equal(maskLiterals("[h]").literals.length, 0);
    assert.equal(maskLiterals("[Color0]").literals.length, 0);
    assert.equal(maskLiterals("[Color57]").literals.length, 0);
    assert.equal(maskLiterals("[Red").literals.length, 0);
  });

  it("reads _; as a literal, not a section break, and a _ at the end as a space", () => {
    assert.deepEqual(splitFormatSections("0_;0"), ["0_;0"]);
    assert.equal(writtenLiterals("_"), " ");
  });
});

describe("splitTextSection", () => {
  it("takes the fourth section, or a last one holding @", () => {
    assert.deepEqual(splitTextSection(["0", "-0", "z", "t"]), { numberSections: ["0", "-0", "z"], textSection: "t" });
    assert.deepEqual(splitTextSection(["yyyy-mm-dd", "@"]), { numberSections: ["yyyy-mm-dd"], textSection: "@" });
    assert.deepEqual(splitTextSection(['"Name: "@']), { numberSections: ["General"], textSection: '"Name: "@' });
  });

  it("leaves sections without @, a quoted @, and more than four as they are", () => {
    assert.deepEqual(splitTextSection(["0", "(0)"]), { numberSections: ["0", "(0)"], textSection: undefined });
    assert.deepEqual(splitTextSection(['0;"@"']), { numberSections: ['0;"@"'], textSection: undefined });
    assert.deepEqual(splitTextSection(["0", '"@"']), { numberSections: ["0", '"@"'], textSection: undefined });
    const five = ["0", "0", "0", "@", "@"];
    assert.deepEqual(splitTextSection(five), { numberSections: five, textSection: undefined });
  });
});

describe("renderTextSection", () => {
  it("writes the text at each @ and the literals around it", () => {
    assert.equal(renderTextSection('"Name: "@', "abc"), "Name: abc");
    assert.equal(renderTextSection("@_)@", "x"), "x x");
    assert.equal(renderTextSection('"none"', "abc"), "none");
    assert.equal(renderTextSection("", "abc"), "");
  });
});

describe("formatWithPattern", () => {
  it("formats a number in the sections before a text section", () => {
    assert.equal(formatWithPattern(-5, "0.00;@"), "-5.00");
    assert.equal(formatWithPattern(5, "@"), "5");
    assert.equal(formatWithPattern(0, '0;-0;"zero";@'), "zero");
  });

  it("writes General in its section, the sign left to a negative section", () => {
    assert.equal(formatWithPattern(1234.5, "General"), "1234.5");
    assert.equal(formatWithPattern(-1234.5, "General"), "-1234.5");
    assert.equal(formatWithPattern(-1234.5, "general;(General)"), "(1234.5)");
    assert.equal(formatWithPattern(3, '"x"General" units"'), "x3 units");
  });
});

describe("TEXT", () => {
  it("answers the accounting format with its space and parentheses", () => {
    assert.equal(formulaValue('=TEXT(1234.5,"#,##0.00_);(#,##0.00)")'), "1,234.50 ");
    assert.equal(formulaValue('=TEXT(-1234.5,"#,##0.00_);(#,##0.00)")'), "(1,234.50)");
    assert.equal(formulaValue('=TEXT(0,"#,##0.00_);(#,##0.00);""-""_)")'), "- ");
  });

  it("drops colours and writes the currency symbol", () => {
    assert.equal(formulaValue('=TEXT(-5,"0;[Red]-0")'), "-5");
    assert.equal(formulaValue('=TEXT(5,"[Color10]0.0")'), "5.0");
    assert.equal(formulaValue('=TEXT(5,"[$€-407]0.00")'), "€5.00");
    assert.equal(formulaValue('=TEXT(1234.5,"[$""$""-409]#,##0.00")'), "$1,234.50");
  });

  it("reads the date codes Excel writes, with ;@ and a locale", () => {
    assert.equal(formulaValue('=TEXT(43832,"yyyy-mm-dd;@")'), "2020-01-02");
    assert.equal(formulaValue('=TEXT(43832,"m/d/yyyy;@")'), "1/2/2020");
    assert.equal(formulaValue('=TEXT(43832,"[$-409]mmmm d, yyyy")'), "January 2, 2020");
    assert.equal(formulaValue('=TEXT(-1,"yyyy-mm-dd;@")'), "#VALUE!");
    assert.equal(formulaValue('=TEXT(-43832,"0;yyyy-mm-dd")'), "2020-01-02");
  });

  it("writes text through the text section, and leaves it alone without one", () => {
    assert.equal(formulaValue('=TEXT("abc","""Name: ""@")'), "Name: abc");
    assert.equal(formulaValue('=TEXT("abc","0;0;0;@""!""")'), "abc!");
    assert.equal(formulaValue('=TEXT("abc","0.00")'), "abc");
    assert.equal(formulaValue('=TEXT("abc","yyyy-mm-dd;@")'), "abc");
  });
});

const baseSeed = Number(process.env.TEXTLAYOUT_SEED ?? Date.now() % 1_000_000);
const PIECES = ["@", "0", "_)", "_ ", "[Red]", "[Color3]", "[$€-407]", "[$-409]", '"a b"', '"q"', "\\;", '\\"', "x", " ", "[h]", "[>1]"];

describe(`plainCode (seed ${baseSeed})`, () => {
  it("writes the same text for every code, however often it is applied", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const code = Array.from({ length: Math.floor(random() * 8) }, () => PIECES[Math.floor(random() * PIECES.length)] ?? "").join("");
      const plain = plainCode(code);
      assert.equal(renderTextSection(plain, "T"), renderTextSection(code, "T"), `seed ${baseSeed}: ${code}`);
      assert.equal(renderTextSection(plainCode(plain), "T"), renderTextSection(code, "T"), `seed ${baseSeed}: ${code}`);
    });
  });
});
