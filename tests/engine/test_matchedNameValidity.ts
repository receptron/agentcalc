// A bound, parameter or defined name is matched upper-cased, so one whose upper case reads as a cell reference, TRUE,
// FALSE or an engine call (`ı1` as I1, `falſe` as FALSE) would stand for every written use of it: such a name is
// refused as the reference itself is (#986). Rerun the generated part with MATCHED_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCellReferenceName, isEngineName, isLogicalName, isValidName, matchedForm } from "../../src/engine/boundNames.ts";
import { nameSpellingProblem } from "../../src/engine/definedNames.ts";
import { isNameSpelling } from "../../src/engine/nameCharacters.ts";
import { plainLetReference } from "../../src/engine/plainLetReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { answerWithNames, formulaValue } from "./formulaAnswers.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const NAME = "#NAME?";
const takesAny = (): boolean => true;
const isReserved = (name: string): boolean => isCellReferenceName(name) || isLogicalName(name) || isEngineName(name);

const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;
const LAST_BMP = 0xffff;
const bmpUnits = (): string[] =>
  Array.from({ length: LAST_BMP + 1 }, (_, code) => code)
    .filter((code) => code < FIRST_SURROGATE || code > LAST_SURROGATE)
    .map((code) => String.fromCharCode(code));

// Each unit written where a cell's column, a logical value's letter or an engine call's letter stands.
const TEMPLATES: readonly ((unit: string) => string)[] = [
  (unit) => `${unit}1`,
  (unit) => `a${unit}1`,
  (unit) => `${unit}a1`,
  (unit) => `fal${unit}e`,
  (unit) => `tru${unit}`,
  (unit) => `LAMBDA.OM${unit}TTED`,
];

describe("a name's matched form", () => {
  const names = bmpUnits().flatMap((unit) => TEMPLATES.map((template) => template(unit)));

  it("of a name that may be bound is never a cell reference, a logical value or an engine call", () => {
    assert.deepEqual(
      names.filter((name) => isValidName(name) && isReserved(matchedForm(name))),
      [],
    );
  });

  it("refuses only a name reserved as written or as matched: every other spelling stays bindable", () => {
    const bindable = (name: string): boolean => isNameSpelling(name) && !isReserved(name) && !isReserved(matchedForm(name));
    assert.deepEqual(
      names.filter((name) => isValidName(name) !== bindable(name)),
      [],
    );
  });

  it("refuses names matched as a cell, TRUE or FALSE, or an engine call; keeps those matched as none", () => {
    ["ı1", "ſ1", "ﬁ1", "ıa1", "falſe", "LAMBDA.OMıTTED"].forEach((name) => assert.equal(isValidName(name), false, name));
    ["ǰ", "ıa", "ß", "é", "ﬀx", "ſx", "tſ"].forEach((name) => assert.equal(isValidName(name), true, name));
  });
});

const [GRID_ROWS, GRID_COLUMNS, ROW_STEP] = [12, 10, 10];
const FIVE = 5;
// A3 and I1, as row and column.
const FIVE_AT = new Set(["2,0", "0,8"]);

/** What `formula` answers just below a grid of distinct numbers, but for A3 and I1 which both hold 5. */
function answerBesideFives(formula: string): CellValue {
  const grid = Array.from({ length: GRID_ROWS }, (_, row) =>
    Array.from({ length: GRID_COLUMNS }, (_cell, col) => ({ v: FIVE_AT.has(`${row},${col}`) ? FIVE : row * ROW_STEP + col + 1 })),
  );
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...grid, [{ v: formula }]] }]);
  return cellAt(sheet?.data ?? [], GRID_ROWS, 0);
}

describe("a LET binding a name matched as a cell (#986)", () => {
  it("is #NAME?, beside the range operator too, so no written cell is passed for its binding", () => {
    ["=LET(ı1,A3,I1:I1)", "=ROWS(LET(ı1,A3,I1:I1):A4)", "=LET(x,I1,ı1,A3,y,x,y)", "=LET(ſ1,A3,S1)"].forEach((formula) =>
      assert.equal(answerBesideFives(formula), NAME, formula),
    );
  });

  it("passes no reference read from its text alone", () => {
    ["LET(ı1,A3,I1:I1)", "LET(x,I1,ı1,A3,y,x,y)", "LET(ﬁ1,A3,FI1)"].forEach((text) => assert.equal(plainLetReference(text, takesAny), null, text));
  });

  it("leaves a name matched as no cell bound, beside the range operator too", () => {
    assert.equal(answerBesideFives("=ROWS(LET(ǰ,A3,ǰ):A4)"), 2);
    assert.equal(plainLetReference("LET(ǰ,A3,ǰ)", takesAny), "A3");
    assert.equal(answerBesideFives("=LET(ıa,A3,ıa)"), 5);
  });

  it("refuses such a LAMBDA parameter when called, and is #CALC! uncalled as a cell-reference parameter is", () => {
    assert.equal(formulaValue("=LAMBDA(ı1,ı1)(7)"), NAME);
    assert.equal(formulaValue("=LAMBDA(ı1,x)"), "#CALC!");
  });

  it("refuses such a defined name, so a written cell reads the cell", () => {
    assert.notEqual(nameSpellingProblem("ı1"), null);
    assert.notEqual(nameSpellingProblem("falſe"), null);
    assert.equal(answerWithNames("=I1+1", [{ name: "ı1", refersTo: "=99" }]), 1);
  });
});

// Letters whose upper case is ASCII (`ı` I, `ſ` S, the ligatures), or no ASCII, beside ASCII letters and digits.
const FIRST = Array.from("ıſﬀﬁﬂﬃﬄﬅﬆßǰéaiIsSfFtTlLeEuUrRcCx");
const REST = [...FIRST, ..."0123456789"];
const MOST_REST = 4;
const baseSeed = Number(process.env["MATCHED_NAME_SEED"] ?? Date.now() % 1_000_000);
const CASES = 120;

describe(`generated names bound by LET (seed ${baseSeed})`, () => {
  it("a name that may be bound answers its binding; any other is #NAME?", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rest = Array.from({ length: Math.floor(random() * (MOST_REST + 1)) }, () => pick(random, REST));
      const name = [pick(random, FIRST), ...rest].join("");
      const expected = isValidName(name) ? 7 : NAME;
      assert.equal(formulaValue(`=LET(${name},7,${name})`), expected, `seed ${baseSeed}: ${name}`);
    });
  });
});
