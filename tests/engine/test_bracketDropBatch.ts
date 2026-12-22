// Which bracketed operands beside ':' lose a pair together in one pass: only where dropping the first droppable pair
// each pass would reach the same.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bracketIndices, droppedTogether, reachedSpans, withoutIndices } from "../../src/engine/bracketDropBatch.ts";
import { formulaTokens, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { rangeChains, type RangeOperand } from "../../src/engine/rangeOperands.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";

const tokensOf = (text: string): FormulaToken[] => formulaTokens(text, SPREADSHEET_ERRORS);

/** The text of each operand batched in `formula`, every bracketed operand of every chain counted droppable. */
function batched(formula: string, binds = false): string[] {
  const tokens = tokensOf(formula);
  const chains = rangeChains(tokens).map(({ operands }) => ({ operands, droppable: operands.filter((operand) => operand.bracketed) }));
  const textOf = ({ first, last }: RangeOperand): string =>
    tokens
      .slice(first, last + 1)
      .map((token) => token.text)
      .join("");
  return droppedTogether(tokens, chains, binds).map(textOf);
}

describe("droppedTogether", () => {
  it("takes every droppable operand in a formula naming no sheet", () => {
    assert.deepEqual(batched("(A1):B2+(C3):(D4)"), ["(A1)", "(C3)", "(D4)"]);
    assert.deepEqual(batched("SUM((A1):B2,(C3):D4)"), ["(A1)", "(C3)"]);
  });

  it("takes the first and the free terms where one has a neighbour that would join what its brackets hold", () => {
    assert.deepEqual(batched("(A1)(B2):(C3)"), ["(B2)"]);
    assert.deepEqual(batched("(A1)(B2):(C3)+(D4):E5"), ["(B2)", "(D4)"]);
    assert.deepEqual(batched("#(A1):(B2)+(C3):D4"), ["(A1)", "(C3)"]);
    assert.deepEqual(batched("(A1):B2+C1!(C3):D4"), ["(A1)"]);
    assert.deepEqual(batched("(A1):B2+(A3):B4+A1:(B2)%"), ["(A1)", "(A3)", "(B2)"]);
  });

  it("takes, where a sheet is named, the first chain's first operand and its calls", () => {
    assert.deepEqual(batched("(A1):(B2):(IF(1,A1,Sheet2!B1))"), ["(A1)", "(IF(1,A1,Sheet2!B1))"]);
  });

  it("takes, where a sheet is named, a chain no other reaches with a separator beside it", () => {
    assert.deepEqual(batched("ROWS((A1):B2)+ROWS((C3):D4)+Sheet2!A1"), ["(A1)", "(C3)"]);
    assert.deepEqual(batched("(A1):B2+(C3):D4+Sheet2!A1"), ["(A1)", "(C3)"]);
  });

  it("takes, where a sheet is named, a chain whose separator stands past spaces or past a group's bracket", () => {
    assert.deepEqual(batched("(A1):S!B2 + (C3):S!D4"), ["(A1)", "(C3)"]);
    assert.deepEqual(batched("((A1):S!B2)+((C3):S!D4)"), ["(A1)", "(C3)"]);
    assert.deepEqual(batched("(A1):S!B2+ ( (C3):S!D4 ) "), ["(A1)", "(C3)"]);
  });

  it("leaves out, where a sheet is named, a chain a space joins to what stands before it", () => {
    assert.deepEqual(batched("(A1):S!B2+B1 (C3):S!D4"), ["(A1)"]);
    assert.deepEqual(batched("(A1):S!B2+A1% (C3):S!D4"), ["(A1)"]);
    assert.deepEqual(batched("(A1):S!B2+(C3):S!D4 %"), ["(A1)"]);
  });

  it("takes every droppable operand in a term naming no sheet, parted from one that does by an operator or comma, names bound or not", () => {
    assert.deepEqual(batched("((A1):B2):(C3)+Sheet2!A1"), ["(A1)", "((A1):B2)", "(C3)"]);
    assert.deepEqual(batched("SUM(((A1):B2):C3,Sheet2!A1)"), ["(A1)", "((A1):B2)"]);
    assert.deepEqual(batched("Sheet2!A1 - (A1):(B2)"), ["(A1)", "(B2)"]);
    assert.deepEqual(batched("((A1):(B2)+Sheet2!A1)"), ["(A1)", "(B2)"]);
    assert.deepEqual(batched("(A1):B2+(C3):D4+Sheet2!A1", true), ["(A1)", "(C3)"]);
  });

  it("leaves out, where a sheet is named, a chain whose term names it, in a group, a call or an operand", () => {
    assert.deepEqual(batched("((A1):(B2):Sheet2!A1+1)"), ["(A1)"]);
    assert.deepEqual(batched("(A1):(B2):SUM(1,Sheet2!A1)"), ["(A1)"]);
    assert.deepEqual(batched("(A1):(B2):(C3!D4)"), ["(A1)"]);
  });

  it("leaves out, where a sheet is named, a chain inside another, beside a group a drop may make a call's, or binding names", () => {
    assert.deepEqual(batched("(A1):S!B2+(B1)((C3):S!D4)"), ["(A1)"]);
    assert.deepEqual(batched("(A1):(B2):Sheet2!C1+(C3):(D4):Sheet2!C1"), ["(A1)", "(C3)"]);
    assert.deepEqual(batched("(A1):(B2):Sheet2!C1+(C3):(D4):Sheet2!C1", true), ["(A1)"]);
  });

  it("takes no term where brackets cross or stay open", () => {
    assert.deepEqual(batched("((A1):(B2)}+Sheet2!A1"), ["(A1)"]);
  });

  it("takes nothing from chains with nothing to drop", () => {
    assert.deepEqual(batched("A1:B2+Sheet2!A1"), []);
    assert.deepEqual(batched("1+2"), []);
  });
});

describe("reachedSpans", () => {
  it("finds spans held, met or touched by another, in any order", () => {
    assert.deepEqual(
      reachedSpans([
        { first: 10, last: 12 },
        { first: 0, last: 2 },
        { first: 4, last: 6 },
        { first: 7, last: 8 },
      ]),
      [false, false, true, true],
    );
    assert.deepEqual(
      reachedSpans([
        { first: 0, last: 9 },
        { first: 3, last: 4 },
      ]),
      [true, true],
    );
    assert.deepEqual(
      reachedSpans([
        { first: 2, last: 3 },
        { first: 2, last: 5 },
      ]),
      [true, true],
    );
  });

  it("finds none among spans a token apart, one alone, or none", () => {
    assert.deepEqual(
      reachedSpans([
        { first: 0, last: 1 },
        { first: 3, last: 4 },
      ]),
      [false, false],
    );
    assert.deepEqual(reachedSpans([{ first: 0, last: 0 }]), [false]);
    assert.deepEqual(reachedSpans([]), []);
  });
});

describe("bracketIndices and withoutIndices", () => {
  const dropped = (text: string): string => {
    const tokens = tokensOf(text);
    return withoutIndices(tokens, new Set(bracketIndices(tokens, { first: 0, last: tokens.length - 1 })))
      .map((token) => token.text)
      .join("");
  };

  it("leave out a pair and the spaces just inside it", () => {
    assert.equal(dropped("(A1)"), "A1");
    assert.equal(dropped("(  A1 B2 )"), "A1 B2");
    assert.equal(dropped("( (A1) )"), "(A1)");
  });

  it("leave out everything of a pair holding only spaces or nothing", () => {
    assert.equal(dropped("(   )"), "");
    assert.equal(dropped("()"), "");
  });
});
