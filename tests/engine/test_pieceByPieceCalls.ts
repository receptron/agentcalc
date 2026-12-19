// Whether a call read piece by piece (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA) holds a position of a
// formula, and whether an argument read only when needed does (heldBackPositions): a reference call there is resolved
// only when its piece is evaluated, one outside is resolved ahead. The generated check compares heldBackPositions with
// a reading of each position on its own. Rerun with HELD_BACK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enclosingCalls, heldBackPositions, insidePieceByPieceCall, namesPieceByPieceCall } from "../../src/engine/pieceByPieceCalls.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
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

const heldAt = (formula: string, piece: string): boolean | undefined => heldBackPositions(blankedLiterals(formula))[formula.indexOf(piece)];

describe("heldBackPositions", () => {
  it("holds every argument of a call read piece by piece and of a deferred LAMBDA call", () => {
    assert.equal(heldAt("IF(c,OFFSET(A1,1,0),2)", "OFFSET"), true);
    assert.equal(heldAt("SUM(1,IFS(c,X(1)))", "X("), true);
    assert.equal(heldAt("LAMBDA.APPLY(F,OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(heldAt("if (c,OFFSET(A1,1,0))", "OFFSET"), true);
  });

  it("holds only FILTER's if_empty and XLOOKUP's if_not_found of their arguments", () => {
    const formula = "FILTER(A0,B0,C0)+XLOOKUP(D0,E0,F0,G0,H0)";
    const held = ["A0", "B0", "C0", "D0", "E0", "F0", "G0", "H0"].map((piece) => heldAt(formula, piece));
    assert.deepEqual(held, [false, false, true, false, false, false, true, false]);
  });

  it("holds nothing outside such an argument: a call's own name, a group, a literal, a name ending in one", () => {
    assert.equal(heldAt("IF(c,1)+OFFSET(A1,1,0)", "OFFSET"), false);
    assert.equal(heldAt("OFFSET(A1,IF(c,1),0)", "OFFSET"), false);
    assert.equal(heldAt("(1,2)+OFFSET(A1,1,0)", "OFFSET"), false);
    assert.equal(heldAt('SUM("IF(",OFFSET(A1,1,0))', "OFFSET"), false);
    assert.equal(heldAt("MYIF(1,OFFSET(A1,1,0))", "OFFSET"), false);
    assert.equal(heldAt("NOTFILTER(1,2,OFFSET(A1,1,0))", "OFFSET"), false);
  });

  it("answers one position per unit, and none for empty or unbalanced text", () => {
    assert.deepEqual(heldBackPositions(""), []);
    assert.deepEqual(heldBackPositions(")IF("), [false, false, false, false]);
    assert.equal(heldBackPositions("IF(1,2)").length, "IF(1,2)".length);
  });
});

describe("namesPieceByPieceCall", () => {
  it("finds such a call anywhere, and nothing in a name that only contains one", () => {
    assert.equal(namesPieceByPieceCall("1+LET(x,1,x)"), true);
    assert.equal(namesPieceByPieceCall("SUM(A1:A3)"), false);
    assert.equal(namesPieceByPieceCall("IFERRORX(1)"), false);
  });
});

const CALL_NAMES = ["IF", "LET", "SUM", "FILTER", "XLOOKUP", "OFFSET", "LAMBDA.APPLY", "IFNA", "X1", ""];
const PIECES = ["A1", "1", ",", "(", ")", " ", "B$2"];

/** Random formula-like text: calls, groups, commas and operands, brackets sometimes left open or closed twice. */
function formulaText(random: Random): string {
  return Array.from({ length: 1 + Math.floor(random() * 24) }, () => (random() < 0.3 ? `${pick(random, CALL_NAMES)}(` : pick(random, PIECES))).join("");
}

/** heldBackPositions' answer at `at`, read from `text` before it alone: each open call's name and argument count. */
function heldByReading(text: string, at: number): boolean {
  const names = enclosingCalls(text, at);
  const commas = names.map(() => 0);
  [...text.slice(0, at)].reduce((depth, char) => {
    if (char === "(") {
      commas[depth] = 0;
      return depth + 1;
    }
    if (char === ")") return Math.max(depth - 1, 0);
    if (char === "," && depth > 0) commas[depth - 1] = (commas[depth - 1] ?? 0) + 1;
    return depth;
  }, 0);
  const lazy: Readonly<Record<string, number>> = { FILTER: 2, XLOOKUP: 3 };
  return names.some(
    (name, depth) => ["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH", "LAMBDA.APPLY"].includes(name) || lazy[name] === commas[depth],
  );
}

const TRIALS = 400;

describe("generated: heldBackPositions", () => {
  const seed = Number(process.env["HELD_BACK_SEED"] ?? Date.now() % 1_000_000);
  it(`answers at each position as that position read on its own (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaText(random)).forEach((text) => {
      const held = heldBackPositions(text);
      held.forEach((isHeld, at) => assert.equal(isHeld, heldByReading(text, at), `seed ${seed}: ${JSON.stringify(text)} at ${at}`));
    });
  });
});
