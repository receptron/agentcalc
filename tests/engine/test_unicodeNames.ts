// LET and LAMBDA names holding letters of any script (#868): `=LET(税率,0.1,100*税率)` is 10. A name with
// letters of other scripts answers what the same formula answers with an ASCII name, however it mixes them
// with ASCII, digits, a function's name or a cell's. Rerun the generated part with UNICODE_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { characterBefore, followsNameCharacter, isNameSpelling } from "../../src/engine/nameCharacters.ts";
import { isValidName } from "../../src/engine/boundNames.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { nameStartBefore } from "../../src/engine/functionName.ts";
import { calculateSheet, errorCodeOf, type SheetData } from "../../src/engine/index.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const NAME = "#NAME?";
const UNREADABLE = "#ERROR!";
const STAND_IN = "nm";

/** What `formula` answers beside 1, 2 and 3 in A1:A3, an error as its code. */
function answer(formula: string): unknown {
  const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: "" }, { v: "" }, { v: formula }]];
  const sheet: SheetData = { name: "Sheet1", data };
  const value = calculateSheet(sheet, undefined, { skipFormatting: true }).data[3]?.[2];
  return errorCodeOf(value) ?? value;
}

describe("how a name is spelled", () => {
  it("takes letters of any script, digits after the first, `_` and `.`", () => {
    ["税率", "é", "café", "りんご", "カタカナ", "ﾃｽﾄ", "한글", "Привет", "α", "Ω1", "Ｘ", "税１", "_税", "税.率", "x税A1", "𠮷", "a𠮷1", "々", "ー"].forEach(
      (name) => assert.equal(isNameSpelling(name), true, name),
    );
  });

  it("refuses a digit or `.` first, and anything that is no letter, digit, `_` or `.`", () => {
    ["", "1税", "１税", ".税", "税-率", "税 率", "・", "税!", "😀", "x😀", "税(", "$税", "税:x", "'税'"].forEach((name) =>
      assert.equal(isNameSpelling(name), false, name),
    );
  });

  it("binds a name of any script that is no cell reference or logical value", () => {
    ["税率", "é", "税A1", "A1税", "éR1C1", "税TRUE"].forEach((name) => assert.equal(isValidName(name), true, name));
    ["A1", "R1C1", "TRUE", "1税", "税 率"].forEach((name) => assert.equal(isValidName(name), false, name));
  });

  it("reads the character before a place whole, a surrogate pair kept together", () => {
    assert.equal(characterBefore("a税", 2), "税");
    assert.equal(characterBefore("a𠮷", 3), "𠮷");
    assert.equal(characterBefore("😀", 2), "😀");
    assert.equal(characterBefore("abc", 0), "");
    assert.equal(followsNameCharacter("𠮷SUM(", 2), true);
    assert.equal(followsNameCharacter("😀SUM(", 2), false);
    assert.equal(followsNameCharacter("(SUM(", 1), false);
    assert.equal(followsNameCharacter("SUM(", 0), false);
  });

  it("finds a call inside a longer name, so `税SUM(` and `𠮷SUM(` call no SUM", () => {
    assert.equal(nameStartBefore("1+税SUM(2)", 3), 2);
    assert.equal(nameStartBefore("𠮷SUM(2)", 2), 0);
    assert.equal(nameStartBefore("1+SUM(2)", 2), 2);
  });

  it("cuts a name holding a cell's letters into one word", () => {
    assert.deepEqual(
      formulaTokens("税A1+A1税").map((token) => [token.kind, token.text]),
      [
        ["word", "税A1"],
        ["other", "+"],
        ["word", "A1税"],
      ],
    );
  });
});

describe("Excel's recorded LET names of other scripts", () => {
  recordedCases("unicode-names-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });

  it("answers the issue's formulas", () => {
    assert.equal(answer("=LET(税率,0.1,100*税率)"), 10);
    assert.equal(answer("=LET(é,2,é*3)"), 6);
    assert.equal(answer("=LAMBDA(値,値*2)(4)"), 8);
    assert.equal(answer("=LET(f,LAMBDA(値,値+1),f(5))"), 6);
    assert.equal(answer("=税率*2"), NAME);
  });
});

// Each holds N where the name goes; the other names they bind are ASCII and none is the stand-in.
const TEMPLATES = [
  "=LET(N,2,N*3)",
  "=LET(N,2,y,3,N+y)",
  "=LAMBDA(N,N*2)(4)",
  "=LET(f,LAMBDA(N,N+1),f(5))",
  "=LET(N,LAMBDA(x,x+1),N(5))",
  "=MAP({1,2},LAMBDA(N,N*10))",
  "=LET(N,A1:A3,SUM(N))",
  '=LET(N,"t",N&N)',
  "=LET(N,SUM,N(1,2))",
  "=LET(N,1,LET(N,2,N)+N)",
  "=N",
  "=REDUCE(0,{1,2,3},LAMBDA(N,v,N+v))",
  "=LET(N,2,N%)",
  "=LET(N,A1,ROW(N))",
  "=LET(N,A1:A3,N(2))",
  "=LET(N,5,N(1))",
  "=LET(N,LAMBDA(x,IF(x<=1,1,x*N(x-1))),N(4))",
  "=LET(N,A1,SUM(N:A3))",
  "=LET(N,IF(TRUE,SUM,MAX),N(1,2))",
  "=LET(N,LAMBDA(x,x*2),g,LAMBDA(h,h(3)),g(N))",
  "=LET(N,A1:A3,INDEX(N,2))",
  "=LET(N,OFFSET(A1,1,0),N)",
];

const OTHER_LETTERS = ["税", "率", "り", "カ", "ﾃ", "é", "ñ", "ü", "α", "Ω", "П", "한", "ש", "م", "Ｘ", "々", "ー", "𠮷"];
const ASCII_PARTS = ["a", "x", "_", "1", ".", "Z9"];
// Parts that make an ASCII run read as something else were the other letters not part of the name.
const LOOKALIKE_PARTS = ["A1", "XFD1", "R1C1", "RC", "C1", "TRUE", "SUM", "IF", "OFFSET", "INDEX", "INDIRECT", "LAMBDA", "LET", "CHOOSE", "ROWS"];

const HALF = 0.5;
const MOST_PARTS = 3;

/** A name holding at least one letter of another script, mixed with ASCII and look-alike parts. */
function generatedName(random: Random): string {
  const first = random() < HALF ? pick(random, OTHER_LETTERS) : pick(random, ["_", "a", "A", "R", "S"]);
  const parts = Array.from({ length: 1 + Math.floor(random() * MOST_PARTS) }, () =>
    pick(random, [pick(random, OTHER_LETTERS), pick(random, ASCII_PARTS), pick(random, LOOKALIKE_PARTS)]),
  );
  const name = [first, ...parts].join("");
  return OTHER_LETTERS.some((letter) => name.includes(letter)) ? name : `${name}${pick(random, OTHER_LETTERS)}`;
}

const written = (template: string, name: string): string => template.replace(/(?<![A-Za-z])N(?![A-Za-z])/g, name);

describe("a name of other scripts, generated", () => {
  const seed = Number(process.env["UNICODE_NAME_SEED"] ?? Date.now() % 1_000_000);
  const random = seededRandom(seed);
  const CASES = 400;

  it(`answers what an ASCII name answers, in LET, LAMBDA and calls (seed ${seed})`, () => {
    const expected = new Map(TEMPLATES.map((template) => [template, answer(written(template, STAND_IN))]));
    Array.from({ length: CASES }, () => [generatedName(random), pick(random, TEMPLATES)] as const).forEach(([name, template]) =>
      assert.deepEqual(answer(written(template, name)), expected.get(template), `${written(template, name)} (seed ${seed})`),
    );
  });

  it(`is refused where a digit leads it or a character no name holds is in it (seed ${seed})`, () => {
    const breakers = ["1", "-", " ", "😀", "・"];
    Array.from({ length: CASES / 4 }, () => [generatedName(random), pick(random, breakers)] as const).forEach(([name, breaker]) => {
      const [first = "", ...rest] = Array.from(name);
      const broken = breaker === "1" ? `${breaker}${name}` : [first, breaker, ...rest].join("");
      // A space before a number (`1`, `.1`) leaves a name beside it, a formula Excel cannot read at all.
      const expected = breaker === " " && /^\.?\d/u.test(rest.join("")) ? UNREADABLE : NAME;
      assert.equal(answer(`=LET(${broken},2,${broken}*3)`), expected, `${broken} (seed ${seed})`);
    });
  });
});
