// Which expressions over arrays may share one evaluation among their elements whose range cells are
// blank past the sheet (the text around the operands reads cells only as values), and the key such
// elements share.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { elementsAlikeOverBlanks, sharedElementKey, type ElementPiece } from "../../src/engine/blankAlikeElements.ts";
import type { ArrayOperand, ArrayOperandKind } from "../../src/engine/arrayExpression.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";

/** The operands `texts` where they first stand in `formula`, after the one before. */
function operandsOf(formula: string, texts: readonly string[], kind: ArrayOperandKind = "range"): ArrayOperand[] {
  return texts.reduce<{ operands: ArrayOperand[]; from: number }>(
    ({ operands, from }, text) => {
      const start = formula.indexOf(text, from);
      assert.ok(start >= 0, `${text} in ${formula}`);
      return { operands: [...operands, { kind, start, end: start + text.length, text }], from: start + text.length };
    },
    { operands: [], from: 0 },
  ).operands;
}

const alike = (formula: string, ...texts: string[]): boolean => elementsAlikeOverBlanks(formula, operandsOf(formula, texts));

describe("elementsAlikeOverBlanks", () => {
  it("shares elements of operators, literals, single cells and value functions", () => {
    assert.equal(alike("(A1:A9>0)*B1:B9", "A1:A9", "B1:B9"), true);
    assert.equal(alike('--(A1:A9="x")', "A1:A9"), true);
    assert.equal(alike('IF(A1:A9>0,B1:B9,"")', "A1:A9", "B1:B9"), true);
    assert.equal(alike("ISBLANK(A1:A9)", "A1:A9"), true);
    assert.equal(alike("N(A1:A9)+1", "A1:A9"), true);
    assert.equal(alike("A1:A9*$C$1-Sheet2!C1", "A1:A9"), true);
    assert.equal(alike("A1:A9*'My Sheet'!C1", "A1:A9"), true);
    assert.equal(alike('A1:A9&"a b, c:d"', "A1:A9"), true);
    assert.equal(alike("(A1:A9=true)+(A1:A9<>FALSE)", "A1:A9", "A1:A9"), true);
    assert.equal(alike("A1:A9=#N/A", "A1:A9"), true);
    assert.equal(alike("iferror(1/A1:A9,0)", "A1:A9"), true);
  });

  it("shares elements when a space stands beside an operator, a bracket or a separator", () => {
    assert.equal(alike("( A1:A9 > 0 ) * B1:B9", "A1:A9", "B1:B9"), true);
    assert.equal(alike("IF( A1:A9 , 1 , 2 )", "A1:A9"), true);
  });

  it("shares elements beside a constant or a call answering a table", () => {
    const formula = "A1:A9*{1,2}+SEQUENCE(9)";
    const operands = [...operandsOf(formula, ["A1:A9"]), ...operandsOf(formula, ["{1,2}"], "constant"), ...operandsOf(formula, ["SEQUENCE(9)"], "call")];
    assert.equal(elementsAlikeOverBlanks(formula, operands), true);
  });

  it("refuses a function of the reference, a volatile function, a name or a user's function", () => {
    assert.equal(alike("ROW(A1:A9)", "A1:A9"), false);
    assert.equal(alike("COLUMN(A1:A9)*1", "A1:A9"), false);
    assert.equal(alike('CELL("row",A1:A9)', "A1:A9"), false);
    assert.equal(alike("OFFSET(A1:A9,1,0)", "A1:A9"), false);
    assert.equal(alike("A1:A9*ROW()", "A1:A9"), false);
    assert.equal(alike("A1:A9+RAND()", "A1:A9"), false);
    assert.equal(alike("A1:A9>NOW()", "A1:A9"), false);
    assert.equal(alike("A1:A9*rate", "A1:A9"), false);
    assert.equal(alike("LET(z,A1:A9,z*2)", "A1:A9"), false);
    assert.equal(alike("MYFUNCTION(A1:A9)", "A1:A9"), false);
    assert.equal(alike("_xlfn.ISBLANK(A1:A9)", "A1:A9"), false);
  });

  it("refuses a reference operator: a range, an intersection, a union, a spill or an implicit intersection", () => {
    assert.equal(alike("A1:A9:C3", "A1:A9"), false);
    assert.equal(alike("A1:A9*SUM(C1:C3)", "A1:A9"), false);
    assert.equal(alike("A1:A9 B1:B9", "A1:A9", "B1:B9"), false);
    assert.equal(alike("(A1:A9 C1)+1", "A1:A9"), false);
    assert.equal(alike("SUM((A1:A9,B1:B9))", "A1:A9", "B1:B9"), false);
    assert.equal(alike("(A1:A9,B1:B9)", "A1:A9", "B1:B9"), false);
    assert.equal(alike("A1:A9,1", "A1:A9"), false);
    assert.equal(alike("A1:A9*C1#", "A1:A9"), false);
    assert.equal(alike("A1:A9*@C1", "A1:A9"), false);
  });

  it("refuses what it does not read as a value: a percent sign, a bracket left open or closed twice, an unknown character", () => {
    assert.equal(alike("A1:A9%", "A1:A9"), false);
    assert.equal(alike("A1:A9)*(1", "A1:A9"), false);
    assert.equal(alike("A1:A9*[1]", "A1:A9"), false);
    assert.equal(alike("A1:A9;1", "A1:A9"), false);
  });

  it("reads an empty formula and one with no operand", () => {
    assert.equal(elementsAlikeOverBlanks("", []), true);
    assert.equal(elementsAlikeOverBlanks("1+2", []), true);
    assert.equal(elementsAlikeOverBlanks("ROW()", []), false);
  });
});

const blank: ElementPiece = { blank: true };
const kept: ElementPiece = { kept: true };
const written = (piece: string | typeof NA_ERROR): ElementPiece => ({ written: piece });

describe("sharedElementKey", () => {
  it("is null when a piece is a cell kept inside the sheet", () => {
    assert.equal(sharedElementKey([blank, kept]), null);
    assert.equal(sharedElementKey([kept]), null);
    assert.equal(sharedElementKey([written("(1)"), kept, blank]), null);
  });

  it("is the same for elements with blank cells in the same places and the same pieces written", () => {
    assert.equal(sharedElementKey([blank, written("(1)")]), sharedElementKey([blank, written("(1)")]));
    assert.equal(sharedElementKey([written('"x"'), written("(2)")]), sharedElementKey([written('"x"'), written("(2)")]));
  });

  it("tells apart a blank cell from written text, an error from its code written as text, and pieces in other places", () => {
    const keys = [
      [blank, written("(1)")],
      [written("(1)"), blank],
      [written(""), written("(1)")],
      [written('""'), written("(1)")],
      [written(NA_ERROR), written("(1)")],
      [written("#N/A"), written("(1)")],
      [blank, written("(2)")],
      [blank, blank],
    ].map(sharedElementKey);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("does not run pieces together", () => {
    assert.notEqual(sharedElementKey([written("ab"), written("c")]), sharedElementKey([written("a"), written("bc")]));
    assert.notEqual(sharedElementKey([written('"a",'), written("b")]), sharedElementKey([written('"a"'), written(",b")]));
  });
});
