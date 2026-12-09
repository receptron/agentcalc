// `^` follows Excel's precedence: a unary sign binds tighter than `^`
// (`-2^2` = 4) and a chain reads left to right (`2^3^2` = 64). The generated
// expressions are checked against a small reference evaluator written from
// those rules, independent of caretToPow. Each operator answers as Excel does, left operand first, the
// first error met winning; an error from `+ - * /` is answered by the engine's operator pass, not the
// translation, so those cases are checked through the engine. A failure prints the seed and the
// expression; rerun one seed with CARET_SEED=<seed>. Signs come spaced and
// unspaced (`1--2`), which separateRepeatedSigns keeps JS from reading as `--`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { caretToPow, separateRepeatedSigns, tokenizeOperators, SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { POWER_CALL, powerOperator } from "../../src/engine/powerOperator.ts";
import { isFormulaError } from "../../src/engine/formulaError.ts";
import { oddRootPower } from "../../src/engine/oddRoot.ts";
import { cellAt } from "./cellAccess.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 2000;
const MAX_DEPTH = 4;
const SMALL_INTEGER_LIMIT = 4;

const space = (random: Random): string => (random() < 0.2 ? " " : "");

function generateAtom(random: Random, depth: number): string {
  if (depth >= MAX_DEPTH || random() < 0.5) return String(Math.floor(random() * SMALL_INTEGER_LIMIT) + 1);
  return `(${generateExpression(random, depth + 1)})`;
}

function generateOperand(random: Random, depth: number): string {
  const signs = random() < 0.3 ? pick(random, ["-", "+", "--", "-+", "+-", "---", " -", " - -", " - "]) : "";
  return signs + generateAtom(random, depth);
}

function generateExpression(random: Random, depth: number): string {
  const terms = [generateOperand(random, depth)];
  const extra = Math.floor(random() * 3);
  Array.from({ length: extra }).forEach(() =>
    terms.push(`${space(random)}${pick(random, ["+", "-", "*", "/", "^", "^"])}${space(random)}`, generateOperand(random, depth)),
  );
  return terms.join("");
}

// Reference evaluator: Excel precedence, written as a recursive-descent parser.
// unary signs > ^ (left to right) > * / > + -
class ExcelOperatorError extends Error {
  constructor(
    code: string,
    readonly fromPower: boolean,
  ) {
    super(code);
  }
}
const powerError = (code: string): ExcelOperatorError => new ExcelOperatorError(code, true);
const operatorError = (code: string): ExcelOperatorError => new ExcelOperatorError(code, false);

interface Cursor {
  text: string;
  position: number;
}

const peek = (cursor: Cursor): string => {
  while (cursor.text[cursor.position] === " ") cursor.position += 1;
  return cursor.text[cursor.position] ?? "";
};

function parsePrimary(cursor: Cursor): number {
  if (peek(cursor) === "(") {
    cursor.position += 1;
    const value = parseSum(cursor);
    assert.equal(peek(cursor), ")", `unbalanced reference input ${cursor.text}`);
    cursor.position += 1;
    return value;
  }
  const digits = /^\d+/.exec(cursor.text.slice(cursor.position))?.[0] ?? "";
  assert.ok(digits !== "", `reference parser stuck at ${cursor.position} in ${cursor.text}`);
  cursor.position += digits.length;
  return Number(digits);
}

function parseSigned(cursor: Cursor): number {
  const sign = peek(cursor);
  if (sign === "-" || sign === "+") {
    cursor.position += 1;
    const value = parseSigned(cursor);
    return sign === "-" ? -value : value;
  }
  return parsePrimary(cursor);
}

// Excel's error for a power with no real, finite answer, thrown as its code; a negative base's real
// odd root is an answer. An integer power below 2^32-1 in magnitude is a loop of multiplies that flush
// a subnormal to 0. Any other negative exponent is the reciprocal of the magnitude power, so a looped
// magnitude below the smallest normal is #DIV/0! and an overflowing one makes the power 0.
function excelPower(base: number, exponent: number): number {
  if (base === 0 && exponent < 0) throw powerError("#DIV/0!");
  if (base === 0 && exponent === 0) throw powerError("#NUM!");
  if (Number.isInteger(exponent) && Math.abs(exponent) < LOOP_EXPONENT_LIMIT) return loopedPower(base, exponent);
  const result = base < 0 && !Number.isInteger(exponent) ? (oddRootPower(base, exponent) ?? Number.NaN) : reciprocalOfMagnitude(base, exponent);
  if (!Number.isFinite(result)) throw powerError("#NUM!");
  return result;
}

const reciprocalOfMagnitude = (base: number, exponent: number): number => (exponent < 0 && 1 / base ** -exponent === 0 ? 0 : base ** exponent);

const SMALLEST_NORMAL = 2 ** -1022;
const flushed = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);
const LOOP_EXPONENT_LIMIT = 2 ** 32 - 1;
function loopedPower(base: number, exponent: number): number {
  if (exponent < 0 && Math.abs(base ** -exponent) < SMALLEST_NORMAL) throw powerError("#DIV/0!");
  const result = base ** exponent;
  if (!Number.isFinite(result)) throw powerError("#NUM!");
  return flushed(result);
}

function parsePower(cursor: Cursor): number {
  let value = parseSigned(cursor);
  while (peek(cursor) === "^") {
    cursor.position += 1;
    value = excelPower(value, parseSigned(cursor));
  }
  return value;
}

// Multiply and divide flush a subnormal result to 0; add and subtract keep one.
function arithmetic(operator: string, left: number, right: number): number {
  if (operator === "/" && right === 0) throw operatorError("#DIV/0!");
  const result = operator === "+" ? left + right : operator === "-" ? left - right : flushed(operator === "*" ? left * right : left / right);
  if (!Number.isFinite(result)) throw operatorError("#NUM!");
  return result;
}

function parseProduct(cursor: Cursor): number {
  let value = parsePower(cursor);
  while (peek(cursor) === "*" || peek(cursor) === "/") {
    const operator = cursor.text[cursor.position];
    cursor.position += 1;
    const right = parsePower(cursor);
    value = arithmetic(operator, value, right);
  }
  return value;
}

function parseSum(cursor: Cursor): number {
  let value = parseProduct(cursor);
  while (peek(cursor) === "+" || peek(cursor) === "-") {
    const operator = cursor.text[cursor.position];
    cursor.position += 1;
    const right = parseProduct(cursor);
    value = arithmetic(operator, value, right);
  }
  return value;
}

interface Expected {
  value: number | string;
  answeredByEngine: boolean;
}
const excelValue = (expr: string): Expected => {
  try {
    return { value: parseSum({ text: expr, position: 0 }), answeredByEngine: false };
  } catch (error) {
    if (error instanceof ExcelOperatorError) return { value: error.message, answeredByEngine: !error.fromPower };
    throw error;
  }
};
const translatedValue = (expr: string): unknown => {
  try {
    return new Function(POWER_CALL, `return (${separateRepeatedSigns(caretToPow(expr))});`)(powerOperator);
  } catch (error) {
    return isFormulaError(error) ? error.display : error;
  }
};

const sameNumber = (left: unknown, right: number | string): boolean =>
  Object.is(left, right) ||
  left === right ||
  (typeof right === "number" && typeof left === "number" && Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(right)));

const calc = (formula: string, row: SheetData["data"][number] = []): unknown =>
  cellAt(new SpreadsheetEngine().calculate({ name: "S", data: [[...row, { v: formula }]] } satisfies SheetData).data, 0, row.length);

const baseSeed = Number(process.env["CARET_SEED"] ?? Date.now() % 1_000_000);

describe("caretToPow against an Excel-precedence reference evaluator", () => {
  it(`agrees on ${GENERATED_CASES} generated expressions (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach((_, index) => {
      const expr = generateExpression(random, 0);
      const expected = excelValue(expr);
      const actual = expected.answeredByEngine ? calc(`=${expr}`) : translatedValue(expr);
      assert.ok(
        sameNumber(actual, expected.value),
        `seed ${baseSeed} case ${index}: ${expr} → ${caretToPow(expr)} gave ${String(actual)}, Excel ${expected.value}`,
      );
    });
  });
});

describe("tokenizeOperators", () => {
  const characters = ['"', "'", "\\", "^", "-", "+", "(", ")", " ", "1", ".", "e", "a", "&", "*"];

  it(`gives the input back when the tokens are joined (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const text = Array.from({ length: Math.floor(random() * 12) }, () => pick(random, characters)).join("");
      assert.equal(
        tokenizeOperators(text)
          .map((token) => token.text)
          .join(""),
        text,
      );
    });
  });

  it("keeps a quoted literal, escapes included, as one token", () => {
    assert.deepEqual(
      tokenizeOperators('"a\\"^b"^2').map((token) => token.kind),
      ["literal", "caret", "number"],
    );
  });

  it("reads a number with a decimal point or an exponent as one token", () => {
    assert.deepEqual(
      tokenizeOperators("1.5e+3^.5").map((token) => token.text),
      ["1.5e+3", "^", ".5"],
    );
  });

  it("returns no tokens for the empty string", () => {
    assert.deepEqual(tokenizeOperators(""), []);
  });
});

describe("^ through the engine", () => {
  it("negates the base before raising it, as Excel does", () => {
    assert.equal(calc("=-2^2"), 4);
    assert.equal(calc("=--2^2"), 4);
    assert.equal(calc("=-+2^2"), 4);
    assert.equal(calc("=-2^3"), -8);
    assert.equal(calc("=-(1+1)^2"), 4);
  });

  it("keeps a binary minus in front of ^ binary", () => {
    assert.equal(calc("=1-2^2"), -3);
    assert.equal(calc("=1 - 2 ^ 2"), -3);
    assert.equal(calc("=1--2^2"), -3);
  });

  it("reads a chain of ^ left to right", () => {
    assert.equal(calc("=2^3^2"), 64);
    assert.equal(calc("=(2^3)^2"), 64);
    assert.equal(calc("=2^(3^2)"), 512);
  });

  it("accepts a signed exponent", () => {
    assert.equal(calc("=2^-2"), 0.25);
    assert.equal(calc("=2*-3^2"), 18);
  });

  it("raises a negative value read from a cell", () => {
    assert.equal(calc("=A1^2", [{ v: -2 }]), 4);
    assert.equal(calc("=-A1^2", [{ v: 3 }]), 9);
    assert.equal(calc("=5-A1^2", [{ v: -3 }]), -4);
  });

  it("raises the result of a function", () => {
    assert.equal(calc("=ABS(-2)^2"), 4);
    assert.equal(calc("=-ABS(-2)^2"), 4);
  });

  it("joins a power with & after evaluating it", () => {
    assert.equal(calc('="a"&-2^2'), "a4");
    assert.equal(calc('="a"&2^3^2'), "a64");
  });

  it("leaves a ^ inside a text literal alone", () => {
    assert.equal(calc('="a^b"'), "a^b");
    assert.equal(calc('="a^b"&1'), "a^b1");
  });

  it("leaves a formula without ^ as it was written", () => {
    assert.equal(calc("=- -2"), 2);
    assert.equal(calc("=1 - -2"), 3);
    assert.equal(calc("=-(2)"), -2);
  });

  it("still reports a dangling ^ as an error", () => {
    assert.equal(calc("=2^"), "#ERROR!");
  });
});
