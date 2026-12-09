// Google Sheets' operator functions. Each page says the function is "equivalent to" its operator:
// ADD https://support.google.com/docs/answer/3093590, MINUS 3093977, MULTIPLY 3093978,
// DIVIDE 3093973, POW 3093603, EQ 3093593, NE 3093981, GT 3098240, GTE 3093975, LT 3093596,
// LTE 3093976, UMINUS 3093606, UPLUS 3093608, UNARY_PERCENT 3093982.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BINARY_OPERATOR_FUNCTIONS, UNARY_OPERATOR_FUNCTIONS, operatorExpression } from "../../src/engine/functions/operator-functions-math.ts";
import { nameStartBefore } from "../../src/engine/functionName.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("operatorExpression", () => {
  it("writes each binary function as its operator between bracketed operands", () => {
    assert.equal(operatorExpression("ADD", ["1", "2"]), "(1)+(2)");
    assert.equal(operatorExpression("pow", ["2", "5"]), "(2)^(5)");
    assert.equal(operatorExpression("GTE", ['"a"', "B1"]), '("a")>=(B1)');
    assert.equal(operatorExpression("NE", ["#N/A", "1"]), "(#N/A)<>(1)");
  });

  it("writes UMINUS and UNARY_PERCENT around their operand", () => {
    assert.equal(operatorExpression("UMINUS", ["-4"]), "-(-4)");
    assert.equal(operatorExpression("UNARY_PERCENT", ["93"]), "(93)%");
  });

  it("is null for another name or the wrong number of operands", () => {
    assert.equal(operatorExpression("SUM", ["1", "2"]), null);
    assert.equal(operatorExpression("UPLUS", ["1"]), null);
    assert.equal(operatorExpression("", []), null);
    assert.equal(operatorExpression("ADD", ["1"]), null);
    assert.equal(operatorExpression("ADD", ["1", "2", "3"]), null);
    assert.equal(operatorExpression("UMINUS", []), null);
    assert.equal(operatorExpression("UMINUS", ["1", "2"]), null);
  });

  it("covers every Google operator function but UPLUS and CONCAT", () => {
    assert.deepEqual([...BINARY_OPERATOR_FUNCTIONS, ...UNARY_OPERATOR_FUNCTIONS].toSorted(), [
      "ADD",
      "DIVIDE",
      "EQ",
      "GT",
      "GTE",
      "LT",
      "LTE",
      "MINUS",
      "MULTIPLY",
      "NE",
      "POW",
      "UMINUS",
      "UNARY_PERCENT",
    ]);
  });
});

const ROW: (string | number)[][] = [[3, 4, "abc", "", "5", "#N/A"]];
const value = (formula: string): unknown => valueBelow(ROW, formula);

describe("the operator functions", () => {
  it("answer Google's sample usages", () => {
    assert.equal(value("=ADD(3,4)"), 7);
    assert.equal(value("=ADD(A1,B1)"), 7);
    assert.equal(value("=EQ(2,3)"), false);
    assert.equal(value("=POW(2,5)"), 32);
    assert.equal(value("=POW(4,0.5)"), 2);
    assert.equal(value("=UPLUS(-4)"), -4);
    assert.equal(value("=UNARY_PERCENT(93)"), 0.93);
    assert.equal(value("=UNARY_PERCENT(100)"), 1);
  });

  it("answer as their operators do", () => {
    assert.equal(value("=MINUS(3,4)"), -1);
    assert.equal(value('=MULTIPLY("2",3)'), 6);
    assert.equal(value("=DIVIDE(1,0)"), "#DIV/0!");
    assert.equal(value('=EQ(C1,"ABC")'), true);
    assert.equal(value('=GT("b","a")'), true);
    assert.equal(value("=LT(1,TRUE)"), true);
    assert.equal(value("=UMINUS(E1)"), -5);
    assert.equal(value("=UMINUS(C1)"), "#VALUE!");
    assert.equal(value("=add(1,2)*10"), 30);
  });

  it("read a blank cell as a blank, and an argument written empty as 0", () => {
    assert.equal(value('=EQ(D1,"")'), true);
    assert.equal(value("=EQ(D1,0)"), true);
    assert.equal(value("=ADD(D1,1)"), 1);
    assert.equal(value("=ADD(,1)"), 1);
    assert.equal(value("=ADD(1,)"), 1);
    assert.equal(value("=ADD(1/0,)"), "#DIV/0!");
    assert.equal(value("=MINUS(5,)"), 5);
    // -0, as `=-D1` is; a cell shows it as 0.
    assert.ok(value("=UMINUS(D1)") === 0);
  });

  it("answer the error the operator answers, the left one first", () => {
    assert.equal(value("=ADD(F1,1)"), "#N/A");
    assert.equal(value("=ADD(#N/A,1/0)"), "#N/A");
    assert.equal(value("=ADD(SQRT(-1),1/0)"), "#NUM!");
    assert.equal(value('=ADD("x",1/0)'), "#VALUE!");
    assert.equal(value("=EQ(1/0,1)"), "#DIV/0!");
  });

  it("UPLUS answers its value unchanged, text included", () => {
    assert.equal(value("=UPLUS(C1)"), "abc");
    assert.equal(value("=UPLUS(TRUE)"), true);
    assert.equal(value("=UPLUS(D1)"), 0);
  });

  it("UNARY_PERCENT reads numeric text as its number, as Excel's % does", () => {
    assert.equal(value('=UNARY_PERCENT("7")'), 0.07);
    assert.equal(value('=UNARY_PERCENT("x")'), "#VALUE!");
  });

  it("take exactly as many arguments as the operator", () => {
    assert.equal(value("=ADD(1)"), "#ERROR!");
    assert.equal(value("=ADD(1,2,3)"), "#ERROR!");
    assert.equal(value("=UMINUS(1,2)"), "#ERROR!");
  });

  it("go element by element over an array, as the operator does", () => {
    assert.deepEqual(spilledBeside("=ADD(A1:A3,10)", [[1], [2], [3]]), [[11], [12], [13]]);
    assert.deepEqual(spilledBeside("=GT({1,2,3},2)", [[1]]), [[false, false, true]]);
    assert.deepEqual(spilledBeside("=UMINUS(SEQUENCE(2))", [[1]]), [[-1], [-2]]);
    assert.deepEqual(spilledBeside("=SUM(ADD(A1:A3,1))", [[1], [2], [3]]), [[9]]);
  });
});

describe("nameStartBefore", () => {
  it("walks back over letters, digits, `_` and `.`", () => {
    assert.equal(nameStartBefore("__pow(2)", 2), 0);
    assert.equal(nameStartBefore("1+_SUM()", 3), 2);
    assert.equal(nameStartBefore("a.MOD(1)", 2), 0);
    assert.equal(nameStartBefore("x9ADD(1)", 2), 0);
  });

  it("stays where it is at the start, or after anything a name does not hold", () => {
    assert.equal(nameStartBefore("ADD(1,2)", 0), 0);
    assert.equal(nameStartBefore("1+ADD(1,2)", 2), 2);
    assert.equal(nameStartBefore('"a"&ADD(1,2)', 4), 4);
    assert.equal(nameStartBefore("(ADD(1,2))", 1), 1);
    assert.equal(nameStartBefore("", 0), 0);
  });
});

describe("a call inside a longer name", () => {
  it("is #NAME?, the longer name being no function's", () => {
    assert.equal(formulaValue("=__pow(2)(3)"), "#NAME?");
    assert.equal(formulaValue("=1+_SUM()"), "#NAME?");
    assert.equal(formulaValue("=1+_POWER(2,3)"), "#NAME?");
    assert.equal(formulaValue("=1+X_ADD(1,2)"), "#NAME?");
  });

  it("leaves a name bound by LET, an underscore first, to call", () => {
    assert.equal(formulaValue("=LET(_f,LAMBDA(x,x*2),_f(3))"), 6);
    assert.equal(formulaValue("=LET(a_b,3,a_b+ABS(-1))"), 4);
  });
});

describe("an operator function by name", () => {
  it("is called as its LAMBDA would be, an underscore in its name included", () => {
    assert.deepEqual(spilledBeside("=MAP({100,-50},UNARY_PERCENT)", [[0]]), [[1, -0.5]]);
    assert.deepEqual(spilledBeside("=MAKEARRAY(2,2,ADD)", [[0]]), [
      [2, 3],
      [3, 4],
    ]);
  });
});

// Operands written as one atom, so `a op b` needs no brackets to mean the same as the call.
const OPERANDS = [
  "A1",
  "B1",
  "C1",
  "D1",
  "E1",
  "F1",
  "0",
  "2",
  "-1.5",
  "1E300",
  '"7"',
  '"x"',
  '""',
  "TRUE",
  "FALSE",
  "#N/A",
  "#VALUE!",
  "QUOTIENT(1,0)",
  "SQRT(-1)",
  '"2020-01-10"',
  '"50%"',
];
const BINARY: readonly (readonly [string, string])[] = [
  ["ADD", "+"],
  ["MINUS", "-"],
  ["MULTIPLY", "*"],
  ["DIVIDE", "/"],
  ["POW", "^"],
  ["EQ", "="],
  ["NE", "<>"],
  ["GT", ">"],
  ["GTE", ">="],
  ["LT", "<"],
  ["LTE", "<="],
];
const baseSeed = Number(process.env["OPERATOR_FUNCTION_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;

describe(`for generated operands (seed ${baseSeed})`, () => {
  it("a binary operator function answers what its operator answers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [name, operator] = pick(random, BINARY);
      const [left, right] = [pick(random, OPERANDS), pick(random, OPERANDS)];
      assert.deepEqual(value(`=${name}(${left},${right})`), value(`=${left}${operator}${right}`), `seed ${baseSeed}: ${name}(${left},${right})`);
    });
  });

  it("UMINUS answers what unary minus answers", () => {
    OPERANDS.forEach((operand) => assert.deepEqual(value(`=UMINUS(${operand})`), value(`=-${operand}`), operand));
  });
});
