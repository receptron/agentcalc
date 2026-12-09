// Function values: a function's name or a LAMBDA written without a call. Excel's recorded answers
// (tests/engine/fixtures/function-values-excel.json), the text rules in src/engine/functionValues.ts and
// src/engine/calledText.ts in both directions, and properties over formulas built from generated function values
// (tests/engine/functionValueForms.ts).
// Rerun the generated part with FUNCTION_VALUE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { FUNCTION_NAMES, LAMBDAS, functionValue } from "./functionValueForms.ts";
import {
  calledValuesWritten,
  choosesCallables,
  functionValueUsesWritten,
  isBareFunctionName,
  isFunctionValueText,
  keepsFunctionValue,
} from "../../src/engine/functionValues.ts";
import { calledTextKind, writtenNames } from "../../src/engine/calledText.ts";

const KNOWN = new Set(["SUM", "ABS", "N", "T", "PI", "MAX", "IF", "CHOOSE", "TYPE", "LET", "LAMBDA", "MAP", "LOG10", "CONCAT", "INDEX"]);
const isFunctionName = (name: string): boolean => KNOWN.has(name.toUpperCase());
const ROWS = [[3], [4]];

describe("function values against Excel's recorded answers", () => {
  recordedCases("function-values-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("writtenNames", () => {
  it("finds names, references and calls outside quoted text and error literals", () => {
    const names = writtenNames('SUM(A1, "ABS", #N/A, f) + g(1)');
    assert.deepEqual(
      names.map(({ name, isReference, callOpen }) => [name, isReference, callOpen !== -1]),
      [
        ["SUM", false, true],
        ["A1", true, false],
        ["f", false, false],
        ["g", false, true],
      ],
    );
  });

  it("reads a cell-like word past the grid as a name, and skips a number's exponent and a sheet's cell", () => {
    assert.deepEqual(
      writtenNames("XFE1").map((written) => written.isReference),
      [false],
    );
    assert.deepEqual(
      writtenNames("1E5+Sheet1!A1").map((written) => written.name),
      ["Sheet1"],
    );
  });

  it("finds nothing in empty text, a string or an error", () => {
    ["", '"SUM"', "#VALUE!", "  ", "123"].forEach((text) => assert.deepEqual(writtenNames(text), [], text));
  });
});

describe("calledTextKind", () => {
  it("is a reference for a cell or range, bracketed or on a sheet", () => {
    ["A1", "(B2)", "$A$1:B3", "Sheet1!A1", "'My sheet'!C4"].forEach((text) => assert.equal(calledTextKind(text, isFunctionName), "reference", text));
  });

  it("is a value for text that holds no function", () => {
    ["5", '"x"', "N((1))", "1+2", "{1,2}", "TRUE"].forEach((text) => assert.equal(calledTextKind(text, isFunctionName), "value", text));
  });

  it("is something else for text that may answer a function", () => {
    ["SUM", "LAMBDA(x,x)", "f(1)", "IF(TRUE,ABS,SUM)", "XFE1"].forEach((text) => assert.equal(calledTextKind(text, isFunctionName), "other", text));
  });
});

describe("keepsFunctionValue", () => {
  it("passes a function value on through LET, LAMBDA, IFERROR and the helpers, and the choices of IF, CHOOSE and IFS", () => {
    [
      ["LET", 1],
      ["map", 1],
      ["_xlfn.REDUCE", 2],
      ["IF", 1],
      ["IF", 2],
      ["CHOOSE", 3],
      ["IFS", 1],
      ["TYPE", 0],
      ["INDEX", 0],
    ].forEach(([callee, index]) => assert.ok(keepsFunctionValue(String(callee), Number(index)), `${callee} ${index}`));
  });

  it("reads a value from every other argument", () => {
    [
      ["IF", 0],
      ["CHOOSE", 0],
      ["IFS", 0],
      ["IFS", 2],
      ["TYPE", 1],
      ["SUM", 0],
      ["ABS", 0],
      ["", 0],
      ["CONCAT", 1],
    ].forEach(([callee, index]) => assert.ok(!keepsFunctionValue(String(callee), Number(index)), `${callee} ${index}`));
  });
});

describe("functionValueUsesWritten", () => {
  it("writes a function value beside an operator or read as a value as #VALUE!", () => {
    assert.equal(functionValueUsesWritten("ABS+1", isFunctionName), "#VALUE!+1");
    assert.equal(functionValueUsesWritten("SUM(1,2)&(SUM)", isFunctionName), "SUM(1,2)&#VALUE!");
    assert.equal(functionValueUsesWritten("ABS(LAMBDA(x,x))", isFunctionName), "ABS(#VALUE!)");
  });

  it("leaves a function value passed on, a call, a bound name, a reference, quoted text and plain values", () => {
    ["TYPE(SUM)", "IF(TRUE,ABS,SUM)", "SUM(1)+1", "LET(sum,5,sum+1)", "LAMBDA(n,n+1)(2)", "A1+1", '"SUM"&1', "", "1+2", "TRUE+1"].forEach((text) =>
      assert.equal(functionValueUsesWritten(text, isFunctionName), text, text),
    );
  });
});

describe("isBareFunctionName and isFunctionValueText", () => {
  it("know a function's name, bracketed or not, and a valid LAMBDA", () => {
    ["SUM", "(sum)", " ABS "].forEach((text) => assert.ok(isBareFunctionName(text, isFunctionName), text));
    ["LAMBDA(x,x)", "(LAMBDA(a,b,a-b))"].forEach((text) => assert.ok(isFunctionValueText(text, isFunctionName), text));
  });

  it("reject a call, a reference, a logical, an unknown name, an invalid LAMBDA and empty text", () => {
    ["SUM(1)", "A1", "LOG10", "TRUE", "FOO", "LAMBDA(1,x)", "", "()"].forEach((text) => assert.ok(!isFunctionValueText(text, isFunctionName), text));
  });
});

describe("choosesCallables and calledValuesWritten", () => {
  it("know IF and CHOOSE with a function among choices that are functions, cells or plain values", () => {
    ["IF(TRUE,ABS,SUM)", "IF(TRUE,ABS)", "CHOOSE(1,SUM,LAMBDA(x,x))", "if(A1>0,sum,abs)", "IF(TRUE,ABS,5)", 'CHOOSE(2,A1,"x",MAX)'].forEach((text) =>
      assert.ok(choosesCallables(text, isFunctionName), text),
    );
  });

  it("reject IF with no branch, choices with no function, a choice that may answer one some other way, and other text", () => {
    [
      "IF(TRUE)",
      "IF(TRUE,ABS,SUM,MAX)",
      "IF(TRUE,5,6)",
      "IF(TRUE,A1,5)",
      "IF(TRUE,f,g)",
      "CHOOSE(1)",
      "CHOOSE(1,SUM,f(1))",
      "SUM(ABS,SUM)",
      "IF(TRUE,ABS,SUM)+1",
      "",
    ].forEach((text) => assert.ok(!choosesCallables(text, isFunctionName), text));
  });

  it("hands a call to each choice, and writes a reference called as #REF! and a value called as LAMBDA.CALLED", () => {
    assert.equal(calledValuesWritten("IF(TRUE,ABS,SUM)(-3)", isFunctionName), "IF(TRUE, ABS(-3), SUM(-3))");
    assert.equal(calledValuesWritten("A1(1)+1", isFunctionName), "#REF!+1");
    assert.equal(calledValuesWritten("(5)(1)", isFunctionName), "LAMBDA.CALLED(5)");
    assert.equal(calledValuesWritten('CHOOSE(2,A1,"x",MAX)(2)', isFunctionName), 'CHOOSE(2, #REF!, LAMBDA.CALLED("x"), MAX(2))');
  });

  it("leaves function calls, LAMBDA calls, a call of a call of an unknown name and text with no call alone", () => {
    ["SUM(1)", "LAMBDA(x,x)(1)", "f(3)(4)", "LOG10(100)", "1+2", "", '"A1(1)"'].forEach((text) =>
      assert.equal(calledValuesWritten(text, isFunctionName), text, text),
    );
  });
});

const baseSeed = Number(process.env["FUNCTION_VALUE_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 150;
const ARGUMENTS = ["1", "-2", "A1", "{1,2}", "3,4"];
const CALLED_VALUES = ["5", '"x"', "TRUE", "N(1)", "(1+2)"];
const REFERENCES = ["A1", "B1", "A1:A2", "$A$2"];

const answer = (formula: string): unknown => valueBelow(ROWS, formula);
const sameAnswer = (left: string, right: string): void => assert.deepEqual(answer(left), answer(right), `seed ${baseSeed}: ${left} vs ${right}`);

describe(`function values over generated formulas (seed ${baseSeed})`, () => {
  it("a function value is TYPE 128, no error, #VALUE! beside an operator and #CALC! alone", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const value = functionValue(random);
      assert.equal(answer(`=TYPE(${value})`), 128, `seed ${baseSeed}: ${value}`);
      assert.equal(answer(`=ISERROR(${value})`), false, `seed ${baseSeed}: ${value}`);
      assert.equal(answer(`=${value}${pick(random, ["+1", '&"a"', "*A1"])}`), "#VALUE!", `seed ${baseSeed}: ${value}`);
      assert.equal(answer(`=${value}`), "#CALC!", `seed ${baseSeed}: ${value}`);
    });
  });

  it("calling IF or CHOOSE of function values calls the chosen one, a plain value chosen is #VALUE!, and a LET name calls what it is bound to", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [x, y, arg] = [functionValue(random), functionValue(random), pick(random, ARGUMENTS)];
      sameAnswer(`=IF(TRUE,${x},${y})(${arg})`, `=(${x})(${arg})`);
      sameAnswer(`=IF(FALSE,${x},${y})(${arg})`, `=(${y})(${arg})`);
      sameAnswer(`=CHOOSE(2,${x},${y})(${arg})`, `=(${y})(${arg})`);
      sameAnswer(`=LET(f,${x},f(${arg}))`, `=(${x})(${arg})`);
      sameAnswer(`=LET(f,${x},MAP({1,-2},f))`, `=MAP({1,-2},${x})`);
      const value = pick(random, CALLED_VALUES);
      sameAnswer(`=IF(TRUE,${x},${value})(${arg})`, `=(${x})(${arg})`);
      sameAnswer(`=IF(TRUE,${x})(${arg})`, `=(${x})(${arg})`);
      assert.equal(answer(`=IF(FALSE,${x})(${arg})`), "#VALUE!", `seed ${baseSeed}: IF(FALSE,${x})`);
      assert.equal(answer(`=LET(f,IF(FALSE,${x},${value}),f(${arg}))`), "#VALUE!", `seed ${baseSeed}: ${x} ${value}`);
    });
  });

  it("calling a reference is #REF! and calling a value that holds no function is #VALUE!", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [reference, value, arg] = [pick(random, REFERENCES), pick(random, CALLED_VALUES), pick(random, ARGUMENTS)];
      assert.equal(answer(`=${reference}(${arg})`), "#REF!", `seed ${baseSeed}: ${reference}(${arg})`);
      assert.equal(answer(`=LAMBDA(g,g(${arg}))(${reference})`), "#REF!", `seed ${baseSeed}: ${reference}`);
      assert.equal(answer(`=LET(f,${value},f(${arg}))`), "#VALUE!", `seed ${baseSeed}: ${value}(${arg})`);
      assert.equal(answer(`=LAMBDA(p,N(p))(1)(${arg})`), "#VALUE!", `seed ${baseSeed}: ${arg}`);
    });
  });
});

describe("the function values the generator draws from", () => {
  it("are function names the registry has and valid LAMBDAs", () => {
    FUNCTION_NAMES.forEach((name) => assert.ok(isFunctionName(name), name));
    LAMBDAS.forEach((lambda) => assert.ok(isFunctionValueText(lambda, isFunctionName), lambda));
  });
});
