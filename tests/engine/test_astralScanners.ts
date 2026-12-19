// Formula scanners index the formula by UTF-16 unit, so a character outside the Basic Multilingual Plane (an emoji,
// two units) moves nothing past it. Each scanner has a case that its old code-point stepping fails, and generated
// formulas must answer alike with an emoji and with a two-unit stand-in in its place.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { codeUnits } from "../../src/engine/codeUnits.ts";
import { enclosingCalls } from "../../src/engine/pieceByPieceCalls.ts";
import { withIntersectionsResolved } from "../../src/engine/implicitIntersection.ts";
import { laterArguments } from "../../src/engine/gridSizedReading.ts";
import { closingBracket } from "../../src/engine/referenceCalls.ts";
import { bareSheetNameAt } from "../../src/engine/sheetReference.ts";
import { tokenizeOperators } from "../../src/engine/translateFormula.ts";
import { spilledBeside, valuesOn } from "./formulaAnswers.ts";

const EMOJI = "😀";
const STAND_IN = "Qz";
const GRID = [
  ["p", 2],
  [3, "q"],
];
const SEED = 158;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;
const MODULUS = 2 ** 31;
const FORMULAS = 300;
const PIECES_MAX = 3;

const answer = (formula: string): string => JSON.stringify(spilledBeside(formula, GRID));

describe("formula scanners past a character outside the Basic Multilingual Plane", () => {
  it("splits text into UTF-16 units", () => {
    assert.deepEqual(codeUnits(`a${EMOJI}b`), ["a", "\ud83d", "\ude00", "b"]);
    assert.deepEqual(codeUnits(""), []);
  });

  it("finds the end of quoted text after an emoji (LAMBDA readers, array literals)", () => {
    assert.equal(answer(`=LAMBDA(x,x)("${EMOJI}")&LAMBDA(x,[y],x)(5)`), `[["${EMOJI}5"]]`);
    assert.equal(answer(`="${EMOJI}"&"foo LAMBDA(x,[y],x) bar"`), `[["${EMOJI}foo LAMBDA(x,[y],x) bar"]]`);
    assert.equal(answer(`={"${EMOJI}","a,b"}`), `[["${EMOJI}","a,b"]]`);
    assert.equal(answer(`=INDEX({"${EMOJI}${EMOJI}","x"},1,2)`), '[["x"]]');
  });

  it("keeps the implicit intersection's reference in place after an emoji", () => {
    assert.equal(answer(`="${EMOJI}"&@A1:A2`), `[["${EMOJI}p"]]`);
    assert.equal(answer(`="${EMOJI}("&@A1:A2`), `[["${EMOJI}(p"]]`);
    // An astral sheet name stays outside the blanked literals, so the bracket scanner meets it.
    assert.equal(withIntersectionsResolved("@(𠮷!A1:A2)+1", { row: 0, col: 3 }), "𠮷!A1+1");
  });

  it("tokenizes quoted text with an emoji whole", () => {
    const tokens = tokenizeOperators(`"${EMOJI}"&1`);
    assert.equal(tokens[0]?.text, `"${EMOJI}"`);
    assert.equal(tokens.map(({ text }) => text).join(""), `"${EMOJI}"&1`);
  });

  it("cuts arguments, closes brackets and names enclosing calls at UTF-16 positions", () => {
    assert.deepEqual(laterArguments(`,'${EMOJI}',2)`), [`'${EMOJI}'`, "2"]);
    assert.equal(closingBracket(`(${EMOJI})`, 0), 3);
    assert.equal(closingBracket(`x(${EMOJI}(a))`, 1), 7);
    assert.deepEqual(enclosingCalls(`IF(${EMOJI},SUM(x`, 10), ["IF", "SUM"]);
  });

  it("answers alike with an emoji and with a two-unit stand-in in quoted text", () => {
    const state = { seed: SEED };
    const next = (): number => {
      state.seed = (state.seed * MULTIPLIER + INCREMENT) % MODULUS;
      return state.seed / MODULUS;
    };
    const indexOf = (count: number): number => Math.floor(next() * count);
    const pieces = ["a", "b,c", "(", ")", "{", "}", "'", "\\\\", "x y", "LAMBDA(x,[y],x)", ","];
    const text = (mark: string): string =>
      `"${Array.from({ length: 1 + indexOf(PIECES_MAX) }, () => pieces[indexOf(pieces.length)] ?? "").join("")}${mark}${pieces[indexOf(pieces.length)] ?? ""}"`;
    const shapes = [
      (mark: string): string => `=LAMBDA(x,x)(${text(mark)})&LAMBDA(x,[y],x)(5)`,
      (mark: string): string => `={${text(mark)},${text("")}}`,
      (mark: string): string => `=INDEX({${text(mark)},${text("")}},1,2)`,
      (mark: string): string => `=IF(TRUE,${text(mark)},A1)&INDEX(A1:B2,2,1)`,
      (mark: string): string => `=CHOOSE(2,${text(mark)},A1:B1)`,
      (mark: string): string => `=${text(mark)}&@A1:A2`,
      (mark: string): string => `=${text(mark)}&OFFSET(A1,1,1)`,
      (mark: string): string => `=LET(v,${text(mark)},v&LAMBDA(x,[y],x)(5))`,
    ];
    Array.from({ length: FORMULAS }).forEach(() => {
      const [shape, at] = [shapes.at(indexOf(shapes.length)) ?? shapes[0], state.seed];
      const withEmoji = shape(EMOJI);
      state.seed = at;
      const withStandIn = shape(STAND_IN);
      assert.equal(answer(withEmoji), answer(withStandIn).replaceAll(STAND_IN, EMOJI), withEmoji);
    });
  });
});

describe("names beside a character outside the Basic Multilingual Plane", () => {
  it("does not read a name ending in SINGLE after an astral letter as the SINGLE function", () => {
    const sheets = [
      { name: "𠮷", data: [[{ v: 8 }]] },
      { name: "𠮷𠮷", data: [[{ v: 9 }]] },
    ];
    assert.deepEqual(valuesOn(sheets, ["=LET(𠮷SINGLE,LAMBDA(x,42),𠮷SINGLE(𠮷!A1))", "=SINGLE(𠮷!A1)"]), [42, 8]);
  });

  it("does not read the end of a longer sheet name after an astral letter as a sheet name", () => {
    assert.equal(bareSheetNameAt("𠮷S!A1", 2), null);
    assert.equal(bareSheetNameAt("𠮷S!A1", 0), "𠮷S");
    assert.equal(bareSheetNameAt("+S!A1", 1), "S");
  });
});
