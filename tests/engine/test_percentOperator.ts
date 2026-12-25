// The postfix `%` operator (#198): `=A1*10%` divides 10 by 100. The evaluator had no rewrite for
// it, so every formula holding one failed the allowlist and came back as its own text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankedLiterals, percentAsDivision, percentOperandStart } from "../../src/engine/percentOperator.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { forTrials, pick } from "./seededRandom.ts";

describe("percentAsDivision", () => {
  it("divides a number, a reference and a name by 100", () => {
    assert.equal(percentAsDivision("10%"), "(10/100)");
    assert.equal(percentAsDivision("A1*10%"), "A1*(10/100)");
    assert.equal(percentAsDivision("$A$1%"), "($A$1/100)");
    assert.equal(percentAsDivision("Sheet2!B3%"), "(Sheet2!B3/100)");
    assert.equal(percentAsDivision("rate%"), "(rate/100)");
    assert.equal(percentAsDivision("1.5%"), "(1.5/100)");
  });

  it("divides a whole bracketed group or call", () => {
    assert.equal(percentAsDivision("(1+1)%"), "((1+1)/100)");
    assert.equal(percentAsDivision("SUM(A1,B1)%"), "(SUM(A1,B1)/100)");
    assert.equal(percentAsDivision("ROUND((1+2)*3,0)%"), "(ROUND((1+2)*3,0)/100)");
  });

  it("divides a quoted sheet reference and a number in E notation whole", () => {
    assert.equal(percentAsDivision("'My Sheet'!A1%"), "('My Sheet'!A1/100)");
    assert.equal(percentAsDivision("1E-2%"), "(1E-2/100)");
  });

  it("divides a sheet reference whose name holds a doubled quote", () => {
    assert.equal(percentAsDivision("'O''Brien'!A1%"), "('O''Brien'!A1/100)");
    assert.equal(percentAsDivision("'a'''!A1%"), "('a'''!A1/100)");
    assert.equal(percentAsDivision("'A'!A1+'B''s'!B1%"), "'A'!A1+('B''s'!B1/100)");
  });

  it("applies a run of % as one bracket dividing by 100 once per %, left to right", () => {
    assert.equal(percentAsDivision("10%%"), "(10/100/100)");
    assert.equal(percentAsDivision("2^50%%%"), "2^(50/100/100/100)");
    assert.equal(percentAsDivision("10% %"), "((10/100)/100)");
  });

  it("drops the space between an operand and its %", () => {
    assert.equal(percentAsDivision("10 %"), "(10/100)");
  });

  it("leaves a % inside a string literal alone", () => {
    assert.equal(percentAsDivision('TEXT(A1,"0%")'), 'TEXT(A1,"0%")');
    assert.equal(percentAsDivision('"a%"&B1%'), '"a%"&(B1/100)');
    assert.equal(percentAsDivision('SUMIF(A1:A3,">10%")'), 'SUMIF(A1:A3,">10%")');
  });

  it("does not pair a bracket of a literal with the formula's", () => {
    assert.equal(percentAsDivision('LEN(")")%'), '(LEN(")")/100)');
  });

  it("leaves a % with no operand before it as written", () => {
    assert.equal(percentAsDivision("%"), "%");
    assert.equal(percentAsDivision("1+%"), "1+%");
    assert.equal(percentAsDivision("(%"), "(%");
    assert.equal(percentAsDivision("1)%"), "1)%");
  });

  it("returns a formula without % unchanged", () => {
    assert.equal(percentAsDivision(""), "");
    assert.equal(percentAsDivision("A1+B1"), "A1+B1");
  });
});

describe("percentOperandStart", () => {
  it("finds where the operand before a % begins", () => {
    assert.equal(percentOperandStart("1+20"), 2);
    assert.equal(percentOperandStart("1+(2*3)"), 2);
    assert.equal(percentOperandStart("1+MAX(2,3)"), 2);
  });

  it("is -1 when nothing is before the %", () => {
    assert.equal(percentOperandStart(""), -1);
    assert.equal(percentOperandStart("1+"), -1);
    assert.equal(percentOperandStart("2)"), -1);
  });
});

describe("blankedLiterals", () => {
  it("blanks the inside of each literal and keeps its length", () => {
    assert.equal(blankedLiterals('A1&"(x)"'), 'A1&"___"');
    assert.equal(blankedLiterals("'a b'!A1"), "'___'!A1");
    assert.equal(blankedLiterals('""'), '""');
    assert.equal(blankedLiterals("no literal"), "no literal");
  });
});

describe("formulas with %", () => {
  it("answers the number divided by 100", () => {
    assert.equal(formulaValue("=10%"), 0.1);
    assert.equal(formulaValue("=50%*2"), 1);
    assert.equal(formulaValue("=SUM(10%,1)"), 1.1);
    assert.equal(formulaValue("=IF(1>0,20%,0)"), 0.2);
  });

  it("binds tighter than ^ and than a leading minus", () => {
    assert.equal(formulaValue("=2^50%"), Math.SQRT2);
    assert.equal(formulaValue("=-50%"), -0.5);
  });

  it("divides a referenced cell", () => {
    assert.equal(valueBelow([[5]], "=A1%"), 0.05);
    assert.equal(valueBelow([[5]], "=A1*10%"), 0.5);
    assert.equal(valueBelow([[200, 25]], "=A1*(1+B1%)"), 250);
  });

  it("keeps a % that is text", () => {
    assert.equal(formulaValue('="a%"'), "a%");
    assert.equal(formulaValue('=TEXT(0.5,"0%")'), "50%");
  });
});

describe("% of a reference to another sheet", () => {
  it("reads a sheet named with a quote", () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "S", data: [[{ v: "='O''Brien'!A1%" }]] },
      { name: "O'Brien", data: [[{ v: 5 }]] },
    ]);
    assert.equal(sheet?.data[0]?.[0], 0.05);
  });
});

// `:` binds tighter than `%`, so a % after a range chain divides the whole chain. Reading back from a bracket stopped
// at the `:` instead, and `(Sheet2!A1):(3)%` came out as the text `(5)(:(3)/100)`.
const PERCENT_SEED = Number(process.env["PERCENT_SEED"] ?? Date.now() % 1_000_000);
const PERCENT_TRIALS = 20_000;
const LONGEST_FORMULA = 10;
// A chain this long took seconds when each link reread everything before it.
const LONG_CHAIN_LINKS = 2000;
const LONG_CHAIN_BUDGET_MS = 250;
const FORMULA_PIECES = ["A1", "$B$2", "'My Sheet'!C3", "Sheet2!D4", "(", ")", ":", "%", "+", "-", "1", "1E-3", "SUM(", ",", '"a%"', '")"', " "];

describe("% after a range chain", () => {
  it("divides the whole chain", () => {
    assert.equal(percentAsDivision("(A1):(3)%"), "((A1):(3)/100)");
    assert.equal(percentAsDivision("(A1):ROWS(B1)%"), "((A1):ROWS(B1)/100)");
    assert.equal(percentAsDivision("1+(A1):B2%"), "1+((A1):B2/100)");
    assert.equal(percentAsDivision("A1:(B2):(C3)%"), "(A1:(B2):(C3)/100)");
    assert.equal(percentAsDivision("A1:B2%"), "(A1:B2/100)");
  });

  it("divides every link of a chain of bracketed operands", () => {
    assert.equal(percentAsDivision("(A1):(B2):(C3)%"), "((A1):(B2):(C3)/100)");
  });

  it("reads a long chain in time that grows with its length, not its square", () => {
    const chain = Array.from({ length: LONG_CHAIN_LINKS }, () => "ROWS(B1)").join(":");
    const started_ms = performance.now();
    assert.equal(percentAsDivision(`${chain}%`), `(${chain}/100)`);
    assert.ok(performance.now() - started_ms < LONG_CHAIN_BUDGET_MS);
  });

  it("leaves a chain with nothing before its first : as written", () => {
    assert.equal(percentAsDivision(":(3)%"), "(:(3)/100)");
    assert.equal(percentAsDivision("+:(3)%"), "+(:(3)/100)");
  });

  it("never opens a division at a : that has an operand before it", () => {
    forTrials(PERCENT_SEED, PERCENT_TRIALS, (random) => {
      const length = 1 + Math.floor(random() * LONGEST_FORMULA);
      const formula = Array.from({ length }, () => pick(random, FORMULA_PIECES)).join("");
      // A `(:` already written is not one the rewrite opened.
      if (formula.includes("(:")) return;
      const written = percentAsDivision(formula);
      const opened = [...written.matchAll(/\(:/g)].map((match) => match.index);
      opened.forEach((at) => {
        const before = written.slice(0, at);
        assert.equal(percentOperandStart(before), -1, `seed ${PERCENT_SEED}: ${formula} → ${written}`);
      });
    });
  });

  it("answers #VALUE! where the chain's last operand is a value, on another sheet or not", () => {
    const answers = ["=('My Sheet'!$E5):ROWS('My Sheet'!B1:C6)%", "=('My Sheet'!E5):(3)%", "=(E5):ROWS(B1:C6)%"].map((formula) => {
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([
        { name: "S", data: [[{ v: formula }]] },
        { name: "My Sheet", data: [[{ v: 5 }]] },
      ]);
      return sheet?.data[0]?.[0];
    });
    assert.deepEqual(answers, ["#VALUE!", "#VALUE!", "#VALUE!"]);
  });

  it("divides each cell of a range written as a chain of bracketed operands", () => {
    assert.equal(valueBelow([[10, 20]], "=SUM(1,(A1):(B1)%,2)"), 3.3);
  });
});
