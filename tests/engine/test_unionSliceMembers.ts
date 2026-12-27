import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLiteralMemberCall, withUnionMembersWritten, type MemberReading } from "../../src/engine/unionSliceMembers.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { evaluateFormula } from "../../src/engine/evaluator.ts";

const READING: MemberReading = {
  referenceOf: (call) => ({ "TAKE(A1:A2,1)": "A1", "INDEX(A1:A2,2)": "A2", "DROP(S!A1:A2,1)": "S!A2", "TAKE(A1:A2,0)": null })[call] ?? null,
  reachesOwnCell: (reference) => reference === "A1:A4",
};

describe("isLiteralMemberCall", () => {
  it("accepts TAKE, DROP and INDEX of one written reference at literal positions", () => {
    ["TAKE(A1:A2,1)", "drop(S!A1:B2,-1,1)", "INDEX(A1:A2,1,1)", " (INDEX($A$1:$A$2,+2)) "].forEach((text) =>
      assert.equal(isLiteralMemberCall(text, READING.reachesOwnCell), true, text),
    );
  });

  it("refuses a calculated position, an empty one, a table or union source, the own cell, and other calls", () => {
    [
      "TAKE(A1:A2,1+0*RAND())",
      "TAKE(A1:A2,ABS(1))",
      "TAKE(B1:C1,,1)",
      "TAKE(A1:A2,1.5)",
      "TAKE({2;5},1)",
      "TAKE((A1,A2),1)",
      "TAKE(A1:A4,1)",
      "INDEX((A1:A4),1)",
      "TAKE(((A1:A4)),1)",
      "TAKE(A1:A2)",
      "OFFSET(A1,0,0)",
      "TAKE(A1:A2,1)+0",
      "",
    ].forEach((text) => assert.equal(isLiteralMemberCall(text, READING.reachesOwnCell), false, text));
  });
});

describe("withUnionMembersWritten", () => {
  it("writes a union's member calls as their references, innermost first", () => {
    [
      ["=SUM((TAKE(A1:A2,1),A3))", "=SUM((A1,A3))"],
      ["=SUM((A3, INDEX(A1:A2,2)))", "=SUM((A3,A2))"],
      ["=SUM(((TAKE(A1:A2,1),A3),DROP(S!A1:A2,1)))", "=SUM(((A1,A3),S!A2))"],
      ['=SUM((TAKE(A1:A2,1),A3))&"(TAKE(A1:A2,1),A3)"', '=SUM((A1,A3))&"(TAKE(A1:A2,1),A3)"'],
    ].forEach(([formula = "", written]) => assert.equal(withUnionMembersWritten(formula, READING), written, formula));
  });

  it("leaves a union with a member it cannot write, a plain union, a call's brackets and a grouping as written", () => {
    [
      "=SUM((TAKE(A1:A2,0),A3))",
      "=SUM((TAKE(A1:A4,1),A3))",
      "=SUM((TAKE(A1:A2,1),1))",
      "=SUM((A1,A3))",
      "=SUM(( (A1, A3) , A2 ))",
      "=計(TAKE(A1:A2,1),A3)",
      "=LET(TAKE,LAMBDA(x,y,1),SUM((TAKE(A1:A2,1),A3)))",
      "=MAP({1},LAMBDA(INDEX,SUM((INDEX(A1:A2,1),A3))))",
      "=LET(drop,LAMBDA(x,y,1),SUM((DROP(A1:A2,1),A3)))",
      "=LET(ıNDEX,LAMBDA(x,y,1),SUM((INDEX(A1:A2,1),A3)))",
      "=SUM((TAKE(XFE1,1),A3))",
      "=SUM((TAKE(A1:A2,1),XFE1))",
      "=SUM(TAKE(A1:A2,1),A3)",
      "=(TAKE(A1:A2,1))",
      "=SUM((TAKE(A1:A2,1)))",
    ].forEach((formula) => assert.equal(withUnionMembersWritten(formula, READING), formula, formula));
  });
});

const ROWS = [[2], [5], [7]];
const DEEP_NESTING = 4000;
const EXCEL_NESTING = 64;
const answer = (formula: string): unknown => valueBelow(ROWS, `=${formula}`);

describe("a union holding a slice in a sheet", () => {
  it("answers as the union written with the slices' references (#574)", () => {
    [
      ["TAKE(A1:A2,1)", "A1"],
      ["DROP(A1:A2,-1)", "A1"],
      ["INDEX(A1:A2,1)", "A1"],
      ["INDEX(A1:A2,1,1)", "A1"],
      ["TAKE(A1:A2,-1)", "A2"],
      ["TAKE(A1:A2,2)", "A1:A2"],
      ["INDEX(A1:A2,0)", "A1:A2"],
    ].forEach(([slice = "", written = ""]) =>
      ["SUM((X,A3))", "COUNT((X,A3))", "AREAS((X,A3))", "SUM((A3,X))", "SUM(((X,A3),A1))"].forEach((form) =>
        assert.deepEqual(answer(form.replace("X", slice)), answer(form.replace("X", written)), form.replace("X", slice)),
      ),
    );
  });

  it("reads as the written union under the readers of a reference, a choice and a binding", () => {
    [
      ["ISREF((TAKE(A1:A2,1),A3))", "ISREF((A1,A3))"],
      ["INDEX((TAKE(A1:A2,1),A3),1,1,2)", "INDEX((A1,A3),1,1,2)"],
      ["ROWS((TAKE(A1:A2,2),A3))", "ROWS((A1:A2,A3))"],
      ["SUM(IF(TRUE,(TAKE(A1:A2,1),A3)))", "SUM(IF(TRUE,(A1,A3)))"],
      ["LET(x,(TAKE(A1:A2,1),A3),SUM(x))", "LET(x,(A1,A3),SUM(x))"],
      ["COUNTA((DROP(A1:A3,1),A1))", "COUNTA((A2:A3,A1))"],
      ["SUM((INDEX(A1:A3,0,1),A1))", "SUM((A1:A3,A1))"],
      ["SUM((INDEX(A1:A2,1,1,1),A3))", "SUM((A1,A3))"],
      ["SUM((S!A1,TAKE(S!A1:A2,-1)))", "SUM((S!A1,S!A2))"],
      ["(TAKE(A1:A2,1),A3)", "(A1,A3)"],
    ].forEach(([sliced = "", written = ""]) => assert.deepEqual(answer(sliced), answer(written), sliced));
  });

  // Main's answers: a member it cannot write keeps the union as written.
  it("reads any other member as before", () => {
    [
      ["SUM((INDEX(A1:A2,3),A3))", "#REF!"],
      ["SUM((TAKE(A1:A2,0),A3))", "#CALC!"],
      ["SUM((DROP(A1:A2,2),A3))", "#CALC!"],
      ["SUM((TAKE(A1:A4,1),A3))", "#REF!"],
      ["SUM((INDEX((A1:A4),1),A3))", "#VALUE!"],
      ["SUM((INDEX(((A1:A4)),1),A3))", "#VALUE!"],
      ["SUM((INDEX((A:A),1),A3))", "#VALUE!"],
      ["SUM((TAKE((A1:A4),1),A3))", "#REF!"],
      ["SUM((TAKE((A1:A2),1),A3))", 0],
      ["SUM((DROP((A1:A2),1),A3))", 0],
      ["SUM((TAKE({2;5},1),A3))", 0],
      ["AREAS((TAKE({2;5},1),A3))", "#VALUE!"],
      ["SUM((TAKE(A1:A2,1)+1,A3))", 0],
      ['SUM((TAKE(A1:A2,"1"),A3))', 0],
    ].forEach(([formula = "", expected]) => assert.deepEqual(answer(String(formula)), expected, String(formula)));
  });

  it("leaves a calculated position, drawn once, as before", () => {
    ["SUM((TAKE(A1:A2,1+0*RAND()),A3))", "SUM((INDEX(A1:A2,1+0*RAND()),A3))"].forEach((formula) => {
      const { answer: answered, draws } = withScriptedDraws([0.5], () => answer(formula));
      assert.deepEqual([answered, draws], [0, 1], formula);
    });
  });
});

describe("a member name bound or beside a call in another script", () => {
  // Main's answers: a member's name a LET binds, or a call named in another script, is read as written.
  it("reads a bound member name and a call named in another script as before", () => {
    [
      ["LET(TAKE,LAMBDA(x,y,RAND()),SUM((TAKE(A1:A2,1),A3)))", "#VALUE!", 1],
      ["LET(DROP,LAMBDA(x,y,3),SUM((DROP(A1:A2,1),A3)))", "#VALUE!", 0],
      ["LET(INDEX,LAMBDA(x,y,3),SUM((INDEX(A1:A2,1),A3)))", "#VALUE!", 0],
      ["LET(計,LAMBDA(x,y,x+y),TAKE,LAMBDA(x,y,RAND()),計(TAKE(A1:A2,1),A3))", 7.5, 1],
      ["LET(ıNDEX,LAMBDA(x,y,RAND()),SUM((INDEX(A1:A2,1),A3)))", "#VALUE!", 1],
      ["LET(計,LAMBDA(x,y,x+y),計(TAKE(A1:A2,1),A3))", 9, 0],
      ["AREAS((INDEX(Missing!A1:A2,1),A3))", "#REF!", 0],
      ["COUNTA((INDEX(Missing!A1:A2,1),A3))", 1, 0],
    ].forEach(([formula = "", expected, draws]) => {
      const run = withScriptedDraws([0.5], () => answer(String(formula)));
      assert.deepEqual([run.answer, run.draws], [expected, draws], String(formula));
    });
  });
});

describe("a slice of a name shaped like a cell past the grid", () => {
  it("reads as the slice of the name it binds", () => {
    ["TAKE", "INDEX"].forEach((name) =>
      assert.deepEqual(answer(`LET(XFE1,A1:A2,SUM((${name}(XFE1,1),A3)))`), answer(`LET(x,A1:A2,SUM((${name}(x,1),A3)))`), name),
    );
  });
});

/** What `formula` answers on another sheet, beside a sheet named `sheet` holding ROWS. */
function answerBesideSheet(sheet: string, formula: string): unknown {
  const [, own] = new SpreadsheetEngine().calculateWorkbook([
    { name: sheet, data: ROWS.map((row) => row.map((v) => ({ v }))) },
    { name: "Own", data: [[{ v: formula }]] },
  ]);
  return own === undefined ? undefined : cellAt(own.data, 0, 0);
}

describe("a slice of a sheet named as a member function", () => {
  it("reads as the written union", () => {
    ["TAKE", "DROP", "INDEX"].forEach((sheet) =>
      assert.deepEqual(
        answerBesideSheet(sheet, `=SUM((TAKE(${sheet}!A1:A2,1),${sheet}!A3))`),
        answerBesideSheet(sheet, `=SUM((${sheet}!A1,${sheet}!A3))`),
        sheet,
      ),
    );
  });
});

describe("many unions side by side", () => {
  it("writes every one", () => {
    const terms = Array.from({ length: 50 }, () => "SUM((TAKE(A1:A2,1),A3))");
    const reading = { referenceOf: () => "A1", reachesOwnCell: () => false };
    assert.equal(withUnionMembersWritten(`=${terms.join("+")}`, reading), `=${terms.map(() => "SUM((A1,A3))").join("+")}`);
  });
});

describe("a union an OFFSET takes", () => {
  it("reads as the written union, drawing as it does", () => {
    [
      ["SUM(OFFSET(INDEX((TAKE(A1:A2,1),A3),1,1,2),RAND()*0,0))", "SUM(OFFSET(INDEX((A1,A3),1,1,2),RAND()*0,0))"],
      ["SUM(OFFSET(INDEX((DROP(A1:A2,-1),A3),1,1,1),0,0))", "SUM(OFFSET(INDEX((A1,A3),1,1,1),0,0))"],
    ].forEach(([sliced = "", written = ""]) => {
      const measure = (formula: string): unknown => {
        const { answer: answered, draws } = withScriptedDraws([0.5], () => answer(formula));
        return [answered, draws];
      };
      assert.deepEqual(measure(sliced), measure(written), sliced);
    });
  });

  // Main's answers: a sibling or a source OFFSET or INDIRECT resolves is no written reference before the outer OFFSET
  // takes the union.
  it("reads a union with a member a reference call resolves as before", () => {
    [
      "SUM(OFFSET(INDEX((TAKE(A1:A2,1),OFFSET(A3,0,0)),1,1,2),RAND()*0,0))",
      'SUM(OFFSET(INDEX((TAKE(A1:A2,1),INDIRECT("A3")),1,1,2),RAND()*0,0))',
      "SUM(OFFSET(INDEX((TAKE(OFFSET(A1:A2,0,0),1),A3),1,1,2),0,0))",
    ].forEach((formula) => {
      const { answer: answered, draws } = withScriptedDraws([0.5], () => answer(formula));
      assert.deepEqual([answered, draws], ["#VALUE!", 0], formula);
    });
  });
});

describe("member calls inside groups of one piece", () => {
  const reading = { referenceOf: () => "A1", reachesOwnCell: () => false };

  it("writes a member wrapped in brackets as its union's piece", () => {
    assert.equal(withUnionMembersWritten("=SUM((((TAKE(A1:A2,1))),A3))", reading), "=SUM((A1,A3))");
  });

  it("writes nested unions within Excel's nesting and leaves deeper ones as written", () => {
    const nested = (depth: number): string => Array.from({ length: depth }).reduce<string>((union) => `(TAKE(A1:A2,1),${union})`, "A3");
    assert.equal(withUnionMembersWritten(`=SUM(${nested(2)})`, reading), "=SUM((A1,(A1,A3)))");
    const deeper = `=SUM(${nested(EXCEL_NESTING + 1)})`;
    assert.equal(withUnionMembersWritten(deeper, reading), deeper);
  });

  it("leaves deeply nested brackets with no union as written", () => {
    const deep = `=IF(FALSE,${"(".repeat(DEEP_NESTING)}TAKE(A1:A2,1)${")".repeat(DEEP_NESTING)},9)`;
    assert.equal(withUnionMembersWritten(deep, reading), deep);
  });
});

describe("a union beside an earlier drawn table that fails", () => {
  // Writing the union reads and draws nothing, so the call keeps the error and draw order of the written union.
  it("answers and draws as the written union", () => {
    [
      ["SUMIF(RANDARRAY(0),1,IF(TRUE,#REF!,(TAKE(A1:A2,1),A3)))", "SUMIF(RANDARRAY(0),1,IF(TRUE,#REF!,(A1,A3)))"],
      ["XLOOKUP(AREAS((TAKE(A1:A2,1),A3)),RANDARRAY(0),#REF!)", "XLOOKUP(AREAS((A1,A3)),RANDARRAY(0),#REF!)"],
      ["COUNTIFS(A1,RAND(),RAND(),AREAS((TAKE(A1:A2,+1),A3)))", "COUNTIFS(A1,RAND(),RAND(),AREAS((A1,A3)))"],
      ["SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((TAKE(A1:A2,+1),A3)))", "SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((A1,A3)))"],
      ["SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((INDEX(A1:A2,+1),A3)))", "SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((A1,A3)))"],
      ["SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((DROP(A1:A2,+1),A3)))", "SUMIFS(A1,A1,RAND(),IF(RAND()<0.7,1/0,NA()),SUM((A2,A3)))"],
    ].forEach(([sliced = "", written = ""]) => {
      const measure = (formula: string): unknown => {
        const { answer: answered, draws } = withScriptedDraws([0.5, 0.6], () => answer(formula));
        return [answered, draws];
      };
      assert.deepEqual(measure(sliced), measure(written), sliced);
    });
  });
});

describe("a union beside a decision a draw makes", () => {
  // The decision is found in the formula as the written union reads, so the same IF is held, or left, in both.
  it("answers and draws as the written union", () => {
    [
      ["SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(TAKE(A1:A2,+1),A3))", "SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(A1,A3))"],
      ["SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(INDEX(A1:A2,+1),A3))", "SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(A1,A3))"],
      ["SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(DROP(A1:A2,+1),A3))", "SUM(ISBLANK(IF(RAND()<2,A11,NOW())),(A2,A3))"],
      ["SUM(ISBLANK(IF(RAND()<SUM((TAKE(A1:A2,1),A3)),A11,NOW())),A1,A3)", "SUM(ISBLANK(IF(RAND()<SUM((A1,A3)),A11,NOW())),A1,A3)"],
      ["SUM(ISBLANK(IF(RAND()<AREAS((INDEX(A1:A2,1),A3)),A11,NOW())),A1,A3)", "SUM(ISBLANK(IF(RAND()<AREAS((A1,A3)),A11,NOW())),A1,A3)"],
    ].forEach(([sliced = "", written = ""]) => {
      const measure = (formula: string): unknown => {
        const { answer: answered, draws } = withScriptedDraws([0.2], () => answer(formula));
        return [answered, draws];
      };
      assert.deepEqual(measure(sliced), measure(written), sliced);
    });
  });
});

describe("a union beside a range end a draw decides", () => {
  // The cell's own formula reads as the written union, so a range end it decides is held, or read, as written.
  it("answers and draws as the written union", () => {
    const slices = ["TAKE(A1:A2,1)", "DROP(A1:A2,-1)", "INDEX(A1:A2,1)"];
    const shapes = [
      (member: string) => `SUM(A1:IF(RAND()<0.5,1,A2))+SUM((${member},A3))`,
      (member: string) => `SUM((${member},A3))+SUM(A1:IF(RAND()<0.5,1,A2))`,
      (member: string) => `COUNT(A1:INDEX(A1:A3,IF(RAND()<0.5,3,1)),ABS((${member},A3)))`,
      (member: string) => `COUNTA(A1:INDEX(A1:A3,IF(RAND()<0.5,3,1)),ABS((${member},A3)))`,
    ];
    const measure = (formula: string): unknown => {
      const { answer: answered, draws } = withScriptedDraws([0.2, 0.9], () => answer(formula));
      return [answered, draws];
    };
    shapes.forEach((shape) => slices.forEach((slice) => assert.deepEqual(measure(shape(slice)), measure(shape("A1")), shape(slice))));
  });
});

describe("a union inside an INDEX whose area a draw picks", () => {
  // A drawn INDEX left for the scope that reads it again is found in the cell's formula as its unions are written.
  it("answers and draws as the written union", () => {
    const rows = [[1], [2], [3], [4]];
    const slices = ["TAKE(A1:A3,2)", "DROP(A1:A3,-1)", "INDEX(A1:A2,0)"];
    const shapes = [
      (member: string) => `TRIMRANGE(INDEX((${member},A3:A4),1,1,1+INT(2*RAND())))`,
      (member: string) => `SUM(TRIMRANGE(INDEX((${member},A3:A4),{1;2},1,1+INT(2*RAND()))))`,
      (member: string) => `SUM(A1:INDEX((${member},A3:A4),{1;2},1,1+INT(RAND()*3)))`,
    ];
    const measure = (formula: string): unknown => {
      const { answer: answered, draws } = withScriptedDraws([0.1, 0.9, 0.9], () => valueBelow(rows, `=${formula}`));
      return [answered, draws];
    };
    shapes.forEach((shape) => slices.forEach((slice) => assert.deepEqual(measure(shape(slice)), measure(shape("A1:A2")), shape(slice))));
  });
});

describe("a union inside an INDEX whose area a draw picks, its member's source normalised", () => {
  // The cell's formula is looked back at as the evaluator reads it, whole columns and spaced colons already written.
  it("answers and draws as the written union", () => {
    const rows = [[1, 10], [2, 20], [3], [4]];
    const slices = ["TAKE(B:B,1)", "INDEX(B:B,1)", "DROP(B1 : B3,-2)"];
    const shapes = [
      (member: string) => `TRIMRANGE(INDEX((${member},A3),1,1,1+INT(2*RAND())))`,
      (member: string) => `SUM(TRIMRANGE(INDEX((${member},A3:A4),{1;2},1,1+INT(2*RAND()))))`,
      (member: string) => `SUM(A1:INDEX((${member},A3:A4),{1;2},1,1+INT(RAND()*3)))`,
    ];
    const measure = (formula: string): unknown => {
      const { answer: answered, draws } = withScriptedDraws([0.1, 0.9, 0.9], () => valueBelow(rows, `=${formula}`));
      return [answered, draws];
    };
    shapes.forEach((shape) => slices.forEach((slice) => assert.deepEqual(measure(shape(slice)), measure(shape("B1")), shape(slice))));
  });
});

describe("a drawn INDEX area looked back at in a formula the calculator normalises", () => {
  // The lookback reads the formula as the evaluator does, so a spaced range draws once with a slice member or without.
  it("answers and draws as the written union, drawing once", () => {
    const rows = [[1, 10], [2, 20], [3], [4]];
    const slices = ["TAKE(B1:B2,1)", "DROP(B1:B2,-1)", "INDEX(B1:B2,1)"];
    const shapes = [
      (member: string) => `TRIMRANGE(INDEX((${member},A3 : A4),1,1,1+INT(2*RAND())))`,
      (member: string) => `SUM(TRIMRANGE(INDEX((${member},A3 : A4),{1;2},1,1+INT(2*RAND()))))`,
      (member: string) => `SUM(A1 : INDEX((${member},A3:A4),{1;2},1,1+INT(RAND()*3)))`,
    ];
    const measure = (formula: string): [unknown, number] => {
      const { answer: answered, draws } = withScriptedDraws([0.1, 0.9, 0.9], () => valueBelow(rows, `=${formula}`));
      return [answered, draws];
    };
    shapes.forEach((shape) => {
      const written = measure(shape("B1"));
      assert.equal(written[1], 1, shape("B1"));
      slices.forEach((slice) => assert.deepEqual(measure(shape(slice)), written, shape(slice)));
    });
  });
});

describe("a root formula read without a cell", () => {
  // Nothing is noted as the cell's formula, and the formula reads as before.
  it("answers as written", () => {
    const context = { rootFormula: "1+1", getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: () => 0 };
    assert.equal(evaluateFormula("1+1", context), 2);
  });
});

describe("a chain of cells each holding a union with a slice member", () => {
  // The union is read on in the same frame, so a chain reads as deep as the written union's.
  it("answers as the chain of written unions", () => {
    const CHAIN_LENGTH = 260;
    const chain = (member: string): unknown => {
      const data = Array.from({ length: CHAIN_LENGTH }, (_, row) => [{ v: row === CHAIN_LENGTH - 1 ? 1 : `=A${row + 2}+AREAS((${member},B3))` }]);
      return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0];
    };
    assert.equal(chain("B1"), 2 * CHAIN_LENGTH - 1);
    ["TAKE(B1:B2,1)", "DROP(B1:B2,-1)", "INDEX(B1:B2,1)"].forEach((slice) => assert.equal(chain(slice), 2 * CHAIN_LENGTH - 1, slice));
  });
});

describe("a union read past an inlined LAMBDA, beside a drawn LET a whole-cell call reads", () => {
  // The cell's own call is told from the formula as it came in, so it keeps its error handling with the union written.
  it("answers and draws as the written union", () => {
    const shapes = [
      (member: string) => `COUNTIF(LET(x,RAND(),x/0),LAMBDA(v,v)(1)+SUM((${member},A3)))`,
      (member: string) => `COUNTIF(LET(x,RAND(),x/0),IF(RAND(),A1,A2)+LAMBDA(v,v)(1)+SUM((${member},A3)))`,
    ];
    const measure = (formula: string): unknown => {
      const { answer: answered, draws } = withScriptedDraws([0.3, 0.8], () => answer(formula));
      return [answered, draws];
    };
    shapes.forEach((shape) =>
      ["TAKE(A1:A2,1)", "DROP(A1:A2,-1)", "INDEX(A1:A2,1)"].forEach((slice) => assert.deepEqual(measure(shape(slice)), measure(shape("A1")), shape(slice))),
    );
  });
});
