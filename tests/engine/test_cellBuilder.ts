import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCellFromInput, looksLikeFormula, parseNonStringInput } from "../../src/engine/cellBuilder.js";
import { pick, seededRandom, type Random } from "./seededRandom.js";

describe("looksLikeFormula", () => {
  it("detects function calls at the start", () => {
    assert.equal(looksLikeFormula("SUM(A1:A3)"), true);
    assert.equal(looksLikeFormula("LOG10(100)"), true);
    // A cell reference before "(" is not a call, though LOG10 has the same shape.
    assert.equal(looksLikeFormula("A1(2)"), false);
    assert.equal(looksLikeFormula("B12(x)"), false);
    assert.equal(looksLikeFormula("MAX(B1, C1)"), true);
    assert.equal(looksLikeFormula("-IF(A1>0, 1, 0)"), true);
  });

  it("detects cell reference + operator", () => {
    assert.equal(looksLikeFormula("A1+B1"), true);
    assert.equal(looksLikeFormula("AA10 * 2"), true);
    assert.equal(looksLikeFormula("A1/B1"), true);
  });

  it("detects numeric arithmetic", () => {
    assert.equal(looksLikeFormula("6/100"), true);
    assert.equal(looksLikeFormula("5 * 2"), true);
    assert.equal(looksLikeFormula("3+4"), true);
  });

  it("rejects plain text", () => {
    assert.equal(looksLikeFormula("hello world"), false);
    assert.equal(looksLikeFormula("apple pie"), false);
    assert.equal(looksLikeFormula(""), false);
  });

  it("rejects bare numbers", () => {
    assert.equal(looksLikeFormula("42"), false);
    assert.equal(looksLikeFormula("3.14"), false);
  });

  it("rejects bare cell refs (no operator)", () => {
    assert.equal(looksLikeFormula("A1"), false);
    assert.equal(looksLikeFormula("AA10"), false);
  });
});

describe("parseNonStringInput", () => {
  it("empty input → empty string", () => {
    assert.equal(parseNonStringInput(""), "");
    assert.equal(parseNonStringInput("   "), "");
  });

  it("formula → prefixed with =", () => {
    assert.equal(parseNonStringInput("SUM(A1:A3)"), "=SUM(A1:A3)");
    assert.equal(parseNonStringInput("A1+B1"), "=A1+B1");
    assert.equal(parseNonStringInput("  6/100  "), "=6/100");
  });

  it("numeric → parsed as number", () => {
    assert.equal(parseNonStringInput("42"), 42);
    assert.equal(parseNonStringInput("3.14"), 3.14);
    assert.equal(parseNonStringInput("-5"), -5);
  });

  it("non-formula non-number → raw string", () => {
    assert.equal(parseNonStringInput("hello"), "hello");
    assert.equal(parseNonStringInput("yes"), "yes");
  });

  it("rejects trailing garbage that parseFloat would silently accept", () => {
    // parseFloat("42abc") returns 42; we want the string preserved.
    assert.equal(parseNonStringInput("42abc"), "42abc");
    assert.equal(parseNonStringInput("100 USD"), "100 USD");
    assert.equal(parseNonStringInput("3.14xyz"), "3.14xyz");
  });

  it("accepts scientific notation", () => {
    assert.equal(parseNonStringInput("1e3"), 1000);
    assert.equal(parseNonStringInput("-2.5E-2"), -0.025);
  });

  it("keeps 15 significant digits of a number typed with more, the rest dropped, as Excel does", () => {
    assert.equal(parseNonStringInput("1234567890123456"), 1234567890123450);
    assert.equal(parseNonStringInput("-1234567890123456789"), -Number("1234567890123450000"));
    assert.equal(parseNonStringInput("+0.99999999999999999"), 0.999999999999999);
    assert.equal(parseNonStringInput("1.2345678901234567E+20"), 1.23456789012345e20);
    assert.equal(parseNonStringInput("123456789012345"), 123456789012345);
  });
});

describe("parseNonStringInput with a leading =", () => {
  it("keeps a formula typed with its = as written", () => {
    assert.equal(parseNonStringInput("=A2+0"), "=A2+0");
    assert.equal(parseNonStringInput("  =B2*2 "), "=B2*2");
    assert.equal(parseNonStringInput("= A2+0"), "= A2+0");
    assert.equal(parseNonStringInput("=2^10"), "=2^10");
    assert.equal(parseNonStringInput("=ROUND(A1*2,0)"), "=ROUND(A1*2,0)");
    assert.equal(parseNonStringInput("=SUM(B2:B3)"), "=SUM(B2:B3)");
    assert.equal(parseNonStringInput("=5"), "=5");
    assert.equal(parseNonStringInput("="), "=");
  });

  const SEED = 722;
  const CASES = 5000;
  const MAX_PIECES = 6;
  const PIECES = [
    "A1",
    "B2",
    "AA10",
    "a2",
    "5",
    "2.5",
    "1e3",
    "SUM(",
    "LOG10(",
    "IF(",
    ")",
    ",",
    ":",
    "+",
    "-",
    "*",
    "/",
    "^",
    "&",
    " ",
    "=",
    '"x"',
    "2025-01-15",
    "2025-01",
    "1:30 PM",
    "abc",
    "$",
    "%",
    ">",
    "TRUE",
  ];
  const typed = (random: Random): string => Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => pick(random, PIECES)).join("");

  it(`never adds a second = (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }, () => typed(random)).forEach((input) => {
      const trimmed = input.trim();
      const stored = parseNonStringInput(input);
      if (trimmed.startsWith("=")) assert.equal(stored, trimmed, input);
      else if (typeof stored === "string" && stored.startsWith("=")) assert.equal(parseNonStringInput(`=${trimmed}`), stored, input);
    });
  });
});

describe("buildCellFromInput", () => {
  it('type "string" → v is coerced String', () => {
    const cell = buildCellFromInput({ type: "string", value: 42 });
    assert.deepEqual(cell, { v: "42" });
  });

  it('type "string" with null value', () => {
    const cell = buildCellFromInput({ type: "string", value: null });
    assert.deepEqual(cell, { v: "null" });
  });

  it('type "number" with numeric formula', () => {
    const cell = buildCellFromInput({
      type: "number",
      value: "",
      formula: "42",
    });
    assert.deepEqual(cell, { v: 42 });
  });

  it("type object with formula input", () => {
    const cell = buildCellFromInput({
      type: "formula",
      value: "",
      formula: "SUM(A1:A3)",
    });
    assert.deepEqual(cell, { v: "=SUM(A1:A3)" });
  });

  it("attaches format when provided", () => {
    const cell = buildCellFromInput({
      type: "number",
      value: "",
      formula: "100",
      format: "$#,##0.00",
    });
    assert.deepEqual(cell, { v: 100, f: "$#,##0.00" });
  });

  it("omits format when empty string", () => {
    const cell = buildCellFromInput({
      type: "number",
      value: "",
      formula: "100",
      format: "",
    });
    assert.deepEqual(cell, { v: 100 });
  });

  it("empty formula input → empty string value", () => {
    const cell = buildCellFromInput({ type: "number", value: "", formula: "" });
    assert.deepEqual(cell, { v: "" });
  });
});
