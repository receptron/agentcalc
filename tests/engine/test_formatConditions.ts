// Conditions in format codes (#297): `[>=1000]` chooses a section by comparison. A negative number
// under conditions keeps the plain-number fallback, its minus sign being undocumented there.
// The generated check: a number 0 or more takes the first section whose condition holds.
// Rerun with CONDITIONS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chooseSection, sectionCondition } from "../../src/engine/formatSections.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("sectionCondition", () => {
  it("reads each comparison, after a colour too", () => {
    const cases: [string, number, boolean][] = [
      ["[>=1000]0", 1000, true],
      ["[>1000]0", 1000, false],
      ["[<5]0", 4.9, true],
      ["[<=-1]0", -1, true],
      ["[=0]0", 0, true],
      ["[<>0]0", 0, false],
      ["[Red][<=100]0", 100, true],
      ["[>.5]0", 0.6, true],
    ];
    cases.forEach(([section, value, holds]) => assert.equal(sectionCondition(section)?.(value), holds, section));
  });

  it("is undefined for a section without one, or a bracket that is no comparison", () => {
    ["0", "[Red]0", "[h]:mm", '"[>1]"0', "[>x]0", "[=>1]0"].forEach((section) => assert.equal(sectionCondition(section), undefined, section));
  });
});

describe("chooseSection with conditions", () => {
  it("takes the first section whose condition holds, else the one without a condition", () => {
    assert.equal(chooseSection(1500, ["[>=1000]0,", "0"])?.code, "[>=1000]0,");
    assert.equal(chooseSection(50, ["[>=1000]0,", "0"])?.code, "0");
    assert.equal(chooseSection(150, ["[<=100]a", "[>100]b"])?.code, "[>100]b");
    assert.equal(chooseSection(7, ["[>100]a", "[>10]b", "c"])?.code, "c");
    assert.equal(chooseSection(50, ["[>=1000]H", "L", "N"])?.code, "N");
    assert.equal(chooseSection(50, ["[>=1000]H", "L"])?.code, "L");
  });

  it("declines a negative number, and a number no section takes", () => {
    assert.equal(chooseSection(-5, ["[>=0]0", "0"]), null);
    assert.equal(chooseSection(5, ["[>100]0"]), null);
    assert.equal(chooseSection(5, ["[>100]a", "[>10]b"]), null);
  });
});

describe("TEXT and the cell display", () => {
  it("scale by section, as the K and M formats do", () => {
    assert.equal(formulaValue('=TEXT(1500,"[>=1000]#,##0,""K"";0")'), "2K");
    assert.equal(formulaValue('=TEXT(2500000,"[>=1000000]0.0,,""M"";[>=1000]0.0,""K"";0")'), "2.5M");
    assert.equal(formulaValue('=TEXT(0,"[=0]""none"";0")'), "none");
    assert.equal(formatNumber(1500, '[>=1000]#,##0,"K";0'), "2K");
    assert.equal(formatNumber(50, "[>=1000]0.00;[>=100]0.00"), "50");
    assert.equal(formatNumber(40000, "[>=44000]yyyy-mm-dd"), "40000");
    assert.equal(formatNumber(-5, "[>=0]0;0"), "-5");
  });

  it("keep the sign of a negative number by falling back to it", () => {
    assert.equal(formulaValue('=TEXT(-5,"[>=0]0;0")'), "-5");
    assert.equal(formatWithPattern(-5, "[>=0]0;0"), null);
  });
});

const baseSeed = Number(process.env["CONDITIONS_SEED"] ?? Date.now() % 1_000_000);

describe(`generated conditions (seed ${baseSeed})`, () => {
  it("write the section whose bound the number passes", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const [low, high] = [Math.floor(random() * 100), 100 + Math.floor(random() * 1000)];
      const value = Math.floor(random() * 1500);
      const expected = value >= high ? "H" : value >= low ? "L" : "N";
      assert.equal(formatWithPattern(value, `[>=${high}]"H";[>=${low}]"L";"N"`), expected, `seed ${baseSeed}: ${value} ${low} ${high}`);
    });
  });
});
