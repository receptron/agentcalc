// A reference to a missing sheet standing alone as an operand is #REF! on either side of an operator, in the cell's
// formula (#434) and in a call's argument or a bracketed part (#492), as an argument a call always reads is since #112.
// Rerun the generated checks with MISSING_SHEET_OPERAND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answeredAheadOfMissingOperand, missingSheetOperand, withMissingSheetOperandsAhead } from "../../src/engine/missingSheetOperands.ts";
import { isFormulaError, propagatedError } from "../../src/engine/formulaError.ts";
import { NA_ERROR, REF_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SHEETS = ["D", "F"];
const DEEP = 4000;
const DATA_SHEET: SheetData = {
  name: "D",
  data: [
    [{ v: 1 }, { v: "=NA()" }],
    [{ v: 2 }, { v: "#REF!" }],
  ],
};

/** Each formula's answer in a workbook whose only other sheet is D: A1 = 1, A2 = 2, B1 = #N/A, B2 = the text #REF!. */
const answers = (formulas: string[]): CellValue[] => valuesOn([DATA_SHEET], formulas);

describe("missingSheetOperand", () => {
  it("finds a missing sheet standing alone as an operand, on either side, bracketed, quoted, signed, as a range, column or row", () => {
    const found: [string, string][] = [
      ["Missing!B1", "Missing!B1"],
      ["NA()+Missing!B1", "Missing!B1"],
      ["Missing!B1+NA()", "Missing!B1"],
      ["NA()&((Missing!B1))", "Missing!B1"],
      ["NA()+'No pe'!A1", "'No pe'!A1"],
      ["NA()*-Missing!B1:B2", "Missing!B1:B2"],
      ["NA()+Missing!A:A", "Missing!A:A"],
      ["Missing!1:1*2", "Missing!1:1"],
      ["SUM(1)+(Missing!B1)", "Missing!B1"],
      ['"(" & Missing!B1', "Missing!B1"],
      ["1.+Missing!B1", "Missing!B1"],
      ["Total.+Missing!B1", "Missing!B1"],
      ["#SPILL!+Missing!B1", "Missing!B1"],
      ["5%-Missing!B1", "Missing!B1"],
      ["{1}*Missing!B1", "Missing!B1"],
      ["D!A1+Missing!B1+Other!C1", "Missing!B1"],
      ["NA()+Missing!XFD1048576", "Missing!XFD1048576"],
      ["NA()+'It''s'!A1", "'It''s'!A1"],
      ["NA()+'Q('!A1", "'Q('!A1"],
      ["NA()+('Q)'!A1)", "'Q)'!A1"],
      [`NA()+${"(".repeat(DEEP)}Missing!B1${")".repeat(DEEP)}`, "Missing!B1"],
      ["NA()+(Missing!B1*2)", "Missing!B1"],
      ["NA()+(-Missing!B1)", "Missing!B1"],
      ["NA()+-(1&(Missing!B1:B2=NA()))", "Missing!B1:B2"],
      [`NA()+${"(1+".repeat(DEEP)}Missing!B1${")".repeat(DEEP)}`, "Missing!B1"],
    ];
    found.forEach(([expr, ref]) => assert.equal(missingSheetOperand(expr, SHEETS), ref, expr));
  });
});

// Formulas in which no operand stands alone on a missing sheet.
const NONE: readonly string[] = [
  "NA()+SUM(Missing!B1)",
  "NA()+IF(FALSE,Missing!B1,1)",
  "(SUM(Missing!B1))+1",
  "SUM(1,Missing!B1",
  'NA()+"Missing!B1"',
  "NA()+d!B1",
  "NA()+#REF!",
  "NA():Missing!B1",
  "D!A1:Missing!B1",
  "Missing!B1:NA()",
  "(Missing!B1,D!A1)",
  "Sheet1:Missing!A1",
  "LAMBDA(x,x)(Missing!B1)",
  "NA()+EchoMe(Missing!B1)",
  "(NA()+Missing!B1",
  "NA()+(Missing!B1,D!A1)",
  "NA()+(NA()+SUM(Missing!B1))",
  "NA()+(1)(Missing!B1+1)",
  "NA()+(Missing!B1+1",
  "NA()+Missing!B1)+(1",
  "NA()+(Missing!B1}",
  "NA()+{Missing!B1;1}",
  'NA()&"a""Missing!B1"',
  "NA()+Missing!1",
  "NA()+Missing!foo",
  "NA():(Missing!B1)",
  "((Missing!B1),D!A1)",
  "NA()+Missing!B1%",
  "NA()+Missing!B1 D!B1",
  "NA()+'D:E'!A1",
  "NA():-Missing!A1",
  "NA():+Missing!A1",
  "NA(): - (Missing!A1)",
  "NA():--Missing!A1",
  "NA()+Missing!A1+[1]D!A1",
  "NA()+Missing!A1+'[1]Data Sheet'!A1",
  "NA()+@-Missing!A1",
  "NA():@-Missing!A1",
  "NA():.-Missing!A1",
  "NA():.+Missing!A1",
  "@Missing!A1",
  "NA()+D!-Missing!A1",
  "NA()+D!A1:D!-Missing!A1",
  "NA()+?-Missing!A1",
  "NA()+D!A1#+Missing!A1",
  "NA()+'[Book.xlsx]D'!A1",
  "NA()+'[1]Data Sheet'!A1",
  "NA()+[1]D!A1",
  "NA()+'D':'E'!A1",
  "NA()+Missing!XFE1",
  "NA()+Missing!A0",
  "NA()+Missing!Total1",
  "NA()+Missing!A1 : A1",
  "NA()+Missing!A1:Missing!A1",
  "NA()+Sales[a+Missing!B1+b]",
  "NA()+SUM(Sales[)]+Missing!B1+1)",
  "",
  "1+2",
];

describe("missingSheetOperand, where no operand stands alone on a missing sheet", () => {
  it("finds nothing inside a call, in a string, beside a range or union, in an operand with more, on a sheet the workbook has, or without the sheet list", () => {
    NONE.forEach((expr) => assert.equal(missingSheetOperand(expr, SHEETS), undefined, expr));
    assert.equal(missingSheetOperand("NA()+Missing!B1", undefined), undefined);
  });
});

describe("answeredAheadOfMissingOperand", () => {
  const outcome = (missing: string | undefined, answer: () => FormulaValue): unknown => {
    try {
      return answeredAheadOfMissingOperand(missing, () => ({ value: answer() })).value;
    } catch (failure) {
      return isFormulaError(failure) ? failure.display : failure;
    }
  };
  it("turns an error answered, thrown, or in a table into #REF! when a missing sheet is an operand", () => {
    assert.equal(
      outcome("Missing!B1", () => NA_ERROR),
      REF_ERROR,
    );
    assert.equal(
      outcome("Missing!B1", () => {
        throw propagatedError("#N/A");
      }),
      "#REF!",
    );
    assert.deepEqual(
      outcome("Missing!B1", () => [[NA_ERROR, 1]]),
      [[REF_ERROR, 1]],
    );
    assert.deepEqual(
      answeredAheadOfMissingOperand("Missing!B1", () => ({ value: NA_ERROR, refusal: "kept" })),
      { value: REF_ERROR, refusal: "kept" },
    );
  });

  it("keeps the answer without a missing sheet, a value, and a failure that is no formula error", () => {
    assert.equal(
      outcome(undefined, () => NA_ERROR),
      NA_ERROR,
    );
    assert.equal(
      outcome("Missing!B1", () => 3),
      3,
    );
    const plain = new Error("too many");
    assert.equal(
      outcome("Missing!B1", () => {
        throw plain;
      }),
      plain,
    );
  });
});

describe("a missing sheet as an operand, in the engine", () => {
  it("is #REF! for the issue's formulas, every operator, either side and a named operator alike", () => {
    const formulas = [
      "=Missing!B1+NA()",
      "=1/0+Missing!B1",
      "=NA()+Missing!B1",
      "=NA()&Missing!B1",
      "=INDEX(ROUND(NA(),Missing!B1:B2),1)",
      "=INDEX(ROUND(1,Missing!B1:B2),1)",
      ...["+", "-", "*", "/", "^", "&", "=", "<>", "<", ">", "<=", ">="].map((operator) => `=NA()${operator}Missing!B1`),
      "=ADD(NA(),Missing!B1)",
      "=EQ(NA(),Missing!B1)",
      "=#N/A+Missing!B1",
      "=D!B1+(Missing!B1)",
      "=(NA()+1)*-Missing!B1",
      "=NA()*2+Missing!B1",
      "=NA()+((Missing!B1))",
      "=NA()+'Q('!A1",
      "='Q('!A1+NA()",
      "=NA()+('Q)'!A1)",
      '=NA()&"a"" b"&Missing!B1',
      "=SORT(1/0)+Missing!B1",
      "=INDEX(NA(),1)+Missing!B1",
      "=Missing!B1+INDEX(NA(),1)",
      "=税SUM(1)+Missing!B1",
      "=NA()+Missing!A:A",
      "=Missing!1:1&NA()",
      "=NA()+'No pe'!A:A",
    ];
    assert.deepEqual(
      answers(formulas),
      formulas.map(() => "#REF!"),
    );
  });
});

// Each formula with main's answer, which it keeps: a written #REF!, a cell holding one, a missing sheet inside a call
// or reached through one, a range's end, a union piece and a malformed reference.
const KEPT: readonly (readonly [string, CellValue])[] = [
  ["=NA()+#REF!", "#N/A"],
  ["=1/0+#REF!", "#DIV/0!"],
  ["=NA()+D!B2", "#N/A"],
  ["=NA()+SUM(Missing!B1)", "#N/A"],
  ["=NA()+IF(FALSE,Missing!B1,1)", "#N/A"],
  ["=IFERROR(NA()+Missing!B1,5)", 5],
  ['=NA()+INDIRECT("Missing!B1")', "#N/A"],
  ["=NA()+LAMBDA(x,Missing!B1)(1)", "#N/A"],
  ["=NA()+LAMBDA(x,x)(Missing!B1)", "#N/A"],
  ["=NA():Missing!B1", "#N/A"],
  ["=SUM(NA():Missing!B1)", "#N/A"],
  ["=(1/0):Missing!B1", "#DIV/0!"],
  ["=(Missing!B1,D!A1)", "#VALUE!"],
  ["=IFNA(NA()+LAMBDA(x,x)(Missing!B1),5)", 5],
  ["=ROUND(NA()+SUM(Missing!B1),0)", "#N/A"],
  ["=ROUND(NA()+#REF!,0)", "#N/A"],
  ["=ROUND(NA():Missing!B1,0)", "#N/A"],
  ["=SUM(NA()+(Missing!B1,D!A1))", "#N/A"],
  ["=ROUND(NA()+Missing!B1+[1]D!A1,0)", "#N/A"],
  ["=ROUND(NA()+Missing!B1,0", "#ERROR!"],
  ["=NA():(Missing!B1)", "#N/A"],
  ["=(1/0):((Missing!B1))", "#DIV/0!"],
  ["=((Missing!B1),D!A1)", "#VALUE!"],
  ['=NA()&"a""Missing!B1"', "#N/A"],
  ["=NA()+Missing!1", "#N/A"],
  ["=NA()+{Missing!B1;1}", "#ERROR!"],
  ["=Missing!XFE1", "#NAME?"],
  ["=NA()+Missing!Total1", "#N/A"],
  ["=NA()+'[Book.xlsx]D'!A1", "#N/A"],
  ["=NA()+'[1]Data Sheet'!A1", "#N/A"],
  ["=NA():-Missing!A1", "#N/A"],
  ["=(1/0):-Missing!B1", "#DIV/0!"],
  ["=1:-Missing!A1", "#VALUE!"],
  ["=NA(): - (Missing!A1)", "#N/A"],
  ["=NA()+@-Missing!A1", "#N/A"],
  ["=NA():@-Missing!A1", "#N/A"],
  ["=1:@-Missing!A1", "#VALUE!"],
  ["=NA()+Missing!A1+'[1]Data Sheet'!A1", "#N/A"],
  ["=NA():.-Missing!A1", "#N/A"],
  ["=NA()+D!-Missing!A1", "#N/A"],
  ["=NA()+?-Missing!A1", "#N/A"],
];

describe("a missing sheet that is not an operand standing alone, in the engine", () => {
  it("keeps the first error in turn", () => {
    assert.deepEqual(
      answers(KEPT.map(([formula]) => formula)),
      KEPT.map(([, answer]) => answer),
    );
  });
});

const OPERANDS = ["NA()", "1/0", "1", "D!A1", "D!B1", '"x"', "#N/A", "TRUE", "(NA()+1)", "SQRT(-1)", "-D!B1", "INDEX(NA(),1)", "SORT(1/0)"];
const OPERATORS = ["+", "-", "*", "/", "^", "&", "=", "<>", "<", ">", "<=", ">="];
const MISSING = ["Missing!B1", "(Missing!B1)", "-Missing!B1", "'No pe'!C3", "Missing!A:A"];
const GENERATED = 300;
const MOST_OPERANDS = 4;
const baseSeed = Number(process.env["MISSING_SHEET_OPERAND_SEED"] ?? Date.now() % 1_000_000);

/** Operands and operators between them, with `missing` at one random place. */
function generatedExpression(random: Random, missing: string): string {
  const count = 2 + Math.floor(random() * (MOST_OPERANDS - 1));
  const place = Math.floor(random() * count);
  const operands = Array.from({ length: count }, (_, at) => (at === place ? missing : pick(random, OPERANDS)));
  return operands.map((operand, at) => (at === 0 ? operand : `${pick(random, OPERATORS)}${operand}`)).join("");
}

describe(`operators over a missing sheet answer #REF! wherever it stands (seed ${baseSeed})`, () => {
  it("for generated operands, and a call around it answers as a written #REF! does", () => {
    const random = seededRandom(baseSeed);
    const expressions = Array.from({ length: GENERATED }, () => generatedExpression(random, "\u0000"));
    const withMissing = answers(expressions.map((expr) => `=${expr.replace("\u0000", pick(random, MISSING))}`));
    const inCall = answers(expressions.map((expr) => `=${expr.replace("\u0000", "SUM(Missing!B1)")}`));
    const written = answers(expressions.map((expr) => `=${expr.replace("\u0000", "#REF!")}`));
    expressions.forEach((expr, index) => {
      assert.equal(withMissing[index], "#REF!", `seed ${baseSeed}: ${expr}`);
      assert.deepEqual(inCall[index], written[index], `seed ${baseSeed}: ${expr} with SUM(Missing!B1)`);
    });
  });
});

/** `expression` written in the engine's call that answers #REF! for its errors. */
const sheetMissing = (expression: string): string => `SHEET.MISSING(${expression})`;

describe("withMissingSheetOperandsAhead", () => {
  it("answers ahead each argument and bracketed part with an operator beside a missing operand, as written", () => {
    const rewritten: [string, string][] = [
      ["ROUND(NA()+Missing!B1,0)", `ROUND(${sheetMissing("NA()+Missing!B1")},0)`],
      ["LET(x,NA(),x+Missing!B1)", `LET(x,NA(),${sheetMissing("x+Missing!B1")})`],
      ["LAMBDA(x,NA()+Missing!B1)(1)", `LAMBDA(x,${sheetMissing("NA()+Missing!B1")})(1)`],
      ["SUM( 1 , -Missing!B1 )", `SUM( 1 ,${sheetMissing(" -Missing!B1 ")})`],
      ["F(G(NA()&(Missing!B1=1)))", `F(G(${sheetMissing("NA()&(Missing!B1=1)")}))`],
      ["LAMBDA(x,x)(NA()+Missing!B1)", `LAMBDA(x,x)(${sheetMissing("NA()+Missing!B1")})`],
      ["ROUND((1+Missing!B1),0)", `ROUND((${sheetMissing("1+Missing!B1")}),0)`],
      ["ROUND(1+(2*(3+Missing!B1)),0)", `ROUND(${sheetMissing("1+(2*(3+Missing!B1))")},0)`],
      ["ROUND(1+((2+Missing!B1)),0)", `ROUND(${sheetMissing("1+((2+Missing!B1))")},0)`],
      ["ROUND(1+(2+Missing!B1)%,0)", `ROUND(1+(${sheetMissing("2+Missing!B1")})%,0)`],
      ["SUM(((1+Missing!B1),D!A1))", `SUM(((${sheetMissing("1+Missing!B1")}),D!A1))`],
      ["NA()+ROUND(1+'a\"b'!A1,0)", `NA()+ROUND(${sheetMissing("1+'a\"b'!A1")},0)`],
    ];
    rewritten.forEach(([written, ahead]) => assert.equal(withMissingSheetOperandsAhead(written, SHEETS), ahead, written));
  });

  it("writes one call however deep the groups standing for the reference nest", () => {
    const depth = 200;
    const nested = `ERROR.TYPE(${"(1+".repeat(depth)}Missing!B1${")".repeat(depth)})`;
    const calls = withMissingSheetOperandsAhead(nested, SHEETS).split("SHEET.MISSING(").length - 1;
    assert.equal(calls, 1);
  });

  it("leaves a lone reference, the formula's own operands, a union, an array constant, a call's operand and malformed text as written", () => {
    const kept = [
      "SUM(Missing!B1)",
      "ROUND((Missing!B1),0)",
      "NA()+Missing!B1",
      "NA()+(Missing!B1*2)",
      "NA()+(1+(2*(3+Missing!B1)))",
      "SUM((NA()+Missing!B1,D!A1))",
      "SUM({1,2}+Missing!B1",
      "INDEX({Missing!B1;1}+1,1)",
      "INDEX({1,(NA()+Missing!B1)},1)",
      "IFNA(NA()+LAMBDA(x,x)(Missing!B1),5)",
      "ROUND(NA():Missing!B1,0)",
      "ROUND(NA()+Missing!B1,0",
      "ROUND(NA()+Missing!B1,0))",
      "ROUND(NA()+Missing!B1,0}",
      "ROUND(NA()+Sales[a]+Missing!B1,0)",
      "ROUND(NA()+D!B1,0)",
    ];
    kept.forEach((written) => assert.equal(withMissingSheetOperandsAhead(written, SHEETS), written, written));
    assert.equal(withMissingSheetOperandsAhead("ROUND(NA()+Missing!B1,0)", undefined), "ROUND(NA()+Missing!B1,0)");
  });
});

describe("a missing sheet as an operand inside a call or a bracketed part, in the engine", () => {
  it("is that expression's #REF!, which the call around it reads", () => {
    const cases: [string, CellValue][] = [
      ["=ROUND(NA()+Missing!B1,0)", "#REF!"],
      ["=LET(x,NA(),x+Missing!B1)", "#REF!"],
      ["=LAMBDA(x,NA()+Missing!B1)(1)", "#REF!"],
      ["=NA()+(Missing!B1*2)", "#REF!"],
      ["=INDEX(NA()+Missing!B1:B2,1)", "#REF!"],
      ["=IFNA(ROUND(NA()+Missing!B1,0),5)", "#REF!"],
      ["=IFERROR(ROUND(NA()+Missing!B1,0),5)", 5],
      ["=ISNA(NA()+Missing!B1)", false],
      ["=ERROR.TYPE(NA()+Missing!B1)", 4],
      ["=IF(TRUE,1,NA()+Missing!B1)", 1],
      ["=ROWS(NA()+Missing!B1:B2)", 2],
      ["=NA()+ROUND(1+Missing!B1,0)", "#N/A"],
      ["=ROUND({1,2}&(Missing!B1&1),0)", "#REF!"],
      ["=(LAMBDA(x,x)(LET(x,1,x)+Missing!B1)/{1,2})", "#REF!"],
    ];
    assert.deepEqual(
      answers(cases.map(([formula]) => formula)),
      cases.map(([, answer]) => answer),
    );
  });
});

describe("the engine's call for a missing-sheet operand", () => {
  it("is out of reach of a name a formula binds or types", () => {
    const cases: [string, CellValue][] = [
      ["=LET(IFERROR,LAMBDA(a,b,42),1+Missing!B1)", "#REF!"],
      ["=LAMBDA(IFERROR,ROUND(1+Missing!B1,0))(LAMBDA(a,b,42))", "#REF!"],
      ["=LET(IFERROR,LAMBDA(a,b,42),IFERROR(NA(),1))", 42],
      ["=SHEET.MISSING(1)", "#NAME?"],
      ["=LET(SHEET.MISSING,LAMBDA(a,b,42),ROUND(1+Missing!B1,0))", "#NAME?"],
    ];
    assert.deepEqual(
      answers(cases.map(([formula]) => formula)),
      cases.map(([, answer]) => answer),
    );
  });

  it("keeps a circular read reported as it is without it", () => {
    const formulas = [
      "=IFERROR((1+Missing!B1)+A1,5)",
      "=(1+Missing!B1)+A1",
      '=ROUND((1+Missing!B1)+INDIRECT("A1"),0)',
      "=ROUND((1+Missing!B1)%+A1,0)",
      "=ROUND((1+Missing!B1)+B1,0)",
    ];
    const reported = formulas.map((formula) => {
      const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }, { v: 1 }]] } satisfies SheetData);
      return [sheet.data[0]?.[0], sheet.errors?.map((error) => error.type)];
    });
    assert.deepEqual(reported, [
      ["#REF!", ["circular"]],
      ["#REF!", ["circular"]],
      ["#REF!", ["circular"]],
      ["#REF!", ["invalid_ref"]],
      ["#REF!", ["invalid_ref"]],
    ]);
  });
});

const AROUND = ["ROUND(#,0)", "SUM(#)", "LET(x,1,#)", "LAMBDA(x,#)(1)", "INDEX(#,1)", "ABS((#))", "IFNA(#,5)", "ERROR.TYPE(#)", "LAMBDA(x,x)(#)"];

/** `expr` with `missing` moved to its first operand, the operators kept in place. */
function missingFirst(operands: string[], operators: string[]): string {
  return operands.map((operand, at) => (at === 0 ? operand : `${operators[at - 1] ?? ""}${operand}`)).join("");
}

describe(`operators over a missing sheet inside a call answer alike wherever it stands (seed ${baseSeed})`, () => {
  it("for generated operands, as with the reference first, and as the call of a written #REF! in its place", () => {
    const random = seededRandom(baseSeed + 1);
    const cases = Array.from({ length: GENERATED }, () => {
      const count = 2 + Math.floor(random() * (MOST_OPERANDS - 1));
      const place = Math.floor(random() * count);
      const missing = pick(random, MISSING);
      const operands = Array.from({ length: count }, (_, at) => (at === place ? missing : pick(random, OPERANDS)));
      const operators = Array.from({ length: count - 1 }, () => pick(random, OPERATORS));
      const first = [missing, ...operands.filter((_, at) => at !== place)];
      const around = pick(random, AROUND);
      const written = around.replace("#", REF_ERROR.code);
      return [around.replace("#", missingFirst(operands, operators)), around.replace("#", missingFirst(first, operators)), written] as const;
    });
    const anywhere = answers(cases.map(([formula]) => `=${formula}`));
    const ahead = answers(cases.map(([, formula]) => `=${formula}`));
    const written = answers(cases.map(([, , formula]) => `=${formula}`));
    cases.forEach(([formula], index) => {
      assert.deepEqual(anywhere[index], ahead[index], `seed ${baseSeed}: ${formula}`);
      assert.deepEqual(anywhere[index], written[index], `seed ${baseSeed}: ${formula} against #REF! in its place`);
    });
  });
});
