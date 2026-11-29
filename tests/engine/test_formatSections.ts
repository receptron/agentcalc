// TEXT's format code with `;` sections and literal text (#200): `"0 ""USD"""` and `"0;(0)"` fell
// back to the bare number, because the parser declined any code holding a quote or a `;`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chooseSection, isOnlyLiterals, maskLiterals, restoreLiterals, splitFormatSections } from "../../src/engine/formatSections.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("splitFormatSections", () => {
  it("splits on each ;", () => {
    assert.deepEqual(splitFormatSections("0;(0)"), ["0", "(0)"]);
    assert.deepEqual(splitFormatSections('0;-0;"zero"'), ["0", "-0", '"zero"']);
    assert.deepEqual(splitFormatSections("0;"), ["0", ""]);
  });

  it("keeps a ; that is quoted or escaped", () => {
    assert.deepEqual(splitFormatSections('"a;b"0'), ['"a;b"0']);
    assert.deepEqual(splitFormatSections("0\\;0"), ["0\\;0"]);
  });

  it("answers one empty section for an empty code", () => {
    assert.deepEqual(splitFormatSections(""), [""]);
  });
});

describe("chooseSection", () => {
  it("formats a negative with the second section, without its minus", () => {
    assert.deepEqual(chooseSection(-5, ["0", "(0)"]), { code: "(0)", value: 5, showsSign: false });
  });

  it("formats zero with the third section and anything else with the first", () => {
    assert.deepEqual(chooseSection(0, ["0", "-0", "z"]), { code: "z", value: 0, showsSign: false });
    assert.deepEqual(chooseSection(0, ["0", "-0"]), { code: "0", value: 0, showsSign: true });
    assert.deepEqual(chooseSection(7, ["0", "-0", "z"]), { code: "0", value: 7, showsSign: true });
  });

  it("keeps the minus when there is no negative section", () => {
    assert.deepEqual(chooseSection(-5, ["0"]), { code: "0", value: -5, showsSign: true });
  });

  it("declines more than four sections", () => {
    assert.equal(chooseSection(1, ["0", "0", "0", "0", "0"]), null);
  });
});

describe("maskLiterals / restoreLiterals", () => {
  it("takes out quoted and escaped literals and puts them back", () => {
    const { masked, literals } = maskLiterals('"No. "0\\%');
    assert.deepEqual(literals, ["No. ", "%"]);
    assert.equal(masked.length, 3);
    assert.equal(restoreLiterals(masked, literals), "No. 0%");
  });

  it("hides placeholder characters written inside quotes", () => {
    const { masked } = maskLiterals('0 "#0,%"');
    assert.equal(masked.replace(/[^#0,%]/g, ""), "0");
  });

  it("reads an unclosed quote as a literal to the end", () => {
    assert.deepEqual(maskLiterals('0"abc').literals, ["abc"]);
  });

  it("keeps a private-use character written in the code as text", () => {
    assert.equal(formatWithPattern(5, "0"), "5");
    assert.equal(formatWithPattern(5, '"a"0'), "a5");
  });

  it("leaves a code without literals as it is", () => {
    assert.deepEqual(maskLiterals("#,##0.00"), { masked: "#,##0.00", literals: [] });
    assert.deepEqual(maskLiterals(""), { masked: "", literals: [] });
  });
});

describe("isOnlyLiterals", () => {
  it("is true for a section of literal text only", () => {
    assert.equal(isOnlyLiterals(maskLiterals('"none"').masked), true);
    assert.equal(isOnlyLiterals(maskLiterals(' "n/a" ').masked), true);
  });

  it("is false for a code with anything else, and for blank text", () => {
    assert.equal(isOnlyLiterals(maskLiterals('0"x"').masked), false);
    assert.equal(isOnlyLiterals(maskLiterals("General").masked), false);
    assert.equal(isOnlyLiterals(""), false);
    assert.equal(isOnlyLiterals("  "), false);
  });
});

describe("formatWithPattern with sections and literals", () => {
  it("writes quoted and escaped literal text", () => {
    assert.equal(formatWithPattern(123, '0 "USD"'), "123 USD");
    assert.equal(formatWithPattern(1, '0" units"'), "1 units");
    assert.equal(formatWithPattern(5, '"No. "0'), "No. 5");
    assert.equal(formatWithPattern(5, "\\$0"), "$5");
  });

  it("does not scale by a % that is quoted or escaped", () => {
    assert.equal(formatWithPattern(5, "0\\%"), "5%");
    assert.equal(formatWithPattern(0.5, '0.0"%"'), "0.5%");
  });

  it("formats a negative with its own section", () => {
    assert.equal(formatWithPattern(-5, "0;(0)"), "(5)");
    assert.equal(formatWithPattern(-1234.5, "#,##0.00;(#,##0.00)"), "(1,234.50)");
    assert.equal(formatWithPattern(5, "0;(0)"), "5");
    assert.equal(formatWithPattern(-0.001, "0;(0)"), "(0)");
  });

  it("formats zero with its own section, which may be literal text only", () => {
    assert.equal(formatWithPattern(0, '0;-0;"zero"'), "zero");
    assert.equal(formatWithPattern(-1, '0;"neg"'), "neg");
  });

  it("shows nothing for an empty section", () => {
    assert.equal(formatWithPattern(-5, "0;"), "");
    assert.equal(formatWithPattern(0, "0;0;"), "");
    assert.equal(formatWithPattern(5, ";0"), "");
    assert.equal(formatWithPattern(5, "0;"), "5");
  });
});

describe("TEXT with a format code read from a cell", () => {
  it("writes the literal and picks the section", () => {
    assert.equal(valueBelow([[123, '0 "USD"']], "=TEXT(A1,B1)"), "123 USD");
    assert.equal(valueBelow([[-5, "0;(0)"]], "=TEXT(A1,B1)"), "(5)");
  });

  it("formats a negative written in the formula with its section", () => {
    assert.equal(valueBelow([[-5]], '=TEXT(A1,"0;(0)")'), "(5)");
    assert.equal(valueBelow([[-5]], '=TEXT(A1,"0;")'), "");
  });
});
