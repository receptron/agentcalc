// Whether a call read piece by piece (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA) holds a position of a
// formula: a reference call there is resolved only when its piece is evaluated, one outside is resolved ahead.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { insidePieceByPieceCall } from "../../src/engine/pieceByPieceCalls.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";

const insideAt = (formula: string, call: string): boolean => insidePieceByPieceCall(blankedLiterals(formula), formula.indexOf(call));

describe("insidePieceByPieceCall", () => {
  it("holds for a call inside any of them, at any depth and in any case", () => {
    ["IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH", "LET", "LAMBDA", "if", "Let"].forEach((name) => {
      assert.equal(insideAt(`${name}(x,OFFSET(A1,1,0))`, "OFFSET"), true, name);
      assert.equal(insideAt(`SUM(${name}(x,SUM(INDIRECT("A1"))))`, "INDIRECT"), true, name);
    });
    assert.equal(insideAt("IF( TRUE ,A1:OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(insideAt("IF (TRUE,OFFSET(A1,1,0))", "OFFSET"), true);
  });

  it("does not hold for a call that only holds one in its arguments, or stands beside one", () => {
    assert.equal(insideAt("ROWS(A1:OFFSET(A1,IF(TRUE,11),0))", "OFFSET"), false);
    assert.equal(insideAt("SUM(A1:INDEX(A1:A12,LET(y,2,y)))", "INDEX"), false);
    assert.equal(insideAt("IF(TRUE,1,2)+SUM(OFFSET(A1,0,0,2))", "OFFSET"), false);
    assert.equal(insideAt("SUM(IF(TRUE,1),OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt("OFFSET(A1,0,0)", "OFFSET"), false);
  });

  it("does not hold for a name that only ends in one, a name in a literal, or a bracket that groups", () => {
    assert.equal(insideAt("MYIF(1,OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt("NOTCHOOSE(1,OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt('SUM("IF(",OFFSET(A1,0,0))', "OFFSET"), false);
    assert.equal(insideAt("(1+(OFFSET(A1,0,0)))", "OFFSET"), false);
  });

  it("does not hold at the start, past the end, or in empty text", () => {
    assert.equal(insidePieceByPieceCall("", 0), false);
    assert.equal(insidePieceByPieceCall("IF(1,2)", 0), false);
    assert.equal(insidePieceByPieceCall("IF(1,2)", "IF(1,2)".length), false);
    assert.equal(insidePieceByPieceCall("IF(1,", "IF(1,".length), true);
  });
});
