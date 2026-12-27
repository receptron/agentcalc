// A drawing OFFSET in FILTER's if_empty is held unread (heldOccurrences.ts, #680): it draws nothing when FILTER keeps a
// row, and when it is read it is resolved once, in its turn, however often the formula around it is evaluated again.
// The generated check rerun with FILTER_OCCURRENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string, script: readonly number[] = SCRIPT): [unknown, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};

const OFFSET_FALLBACK = "OFFSET(A1,@,0)";
const filter = (bound: string, displacement: string, fallback = OFFSET_FALLBACK): string =>
  `FILTER(A1:A2,A1:A2>${bound},${fallback.replace("@", displacement)})`;
const [KEPT, EMPTY] = ["0", "99"];
const TRAILING = '&"|"&RAND()';

describe("a fallback FILTER does not read draws nothing", () => {
  it("answers the rows kept, a later draw taking the first value", () => {
    assert.deepEqual(measured(filter(KEPT, "RAND()")), [1, 0]);
    assert.deepEqual(measured(`ROWS(${filter(KEPT, "RAND()")})`), [2, 0]);
    assert.deepEqual(measured(`ROWS(${filter(KEPT, "RAND()")})${TRAILING}`), ["2|0.3", 1]);
    assert.deepEqual(measured(`ROWS(${filter(KEPT, "RAND()-2")})`), [2, 0]);
  });
});

describe("a fallback FILTER reads is resolved once, in its turn", () => {
  it("draws once where the formula around it is evaluated again", () => {
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "IF(TRUE,RAND())")}+0)`), [1, 1]);
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "IF(TRUE,RAND()*2)")}+0)`), [1, 1]);
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "IF(TRUE,RAND()*2)")}+0)${TRAILING}`), ["1|0.8", 2]);
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "IF(TRUE,RAND()-2)")}+0)`), ["#REF!", 1]);
  });

  it("gives two fallbacks written alike a draw each, in the order written", () => {
    assert.deepEqual(measured(`POWER(${filter(EMPTY, "IF(TRUE,RAND())")},${filter(EMPTY, "IF(TRUE,RAND())")})`), [1, 2]);
    assert.deepEqual(measured(`POWER(${filter(EMPTY, "IF(TRUE,RAND()*2)")},${filter(EMPTY, "IF(TRUE,RAND()*2)")})`), [1, 2]);
    assert.deepEqual(measured(`POWER(${filter(EMPTY, "RAND()*2")},${filter(EMPTY, "RAND()*2")})`), [1, 2]);
  });

  it("holds a fallback whose references are written in lower case", () => {
    [`FILTER(A1:A2,A1:A2>0,OFFSET(a1,RAND()*2,0))${TRAILING}`, `FILTER($a$1:$a$2,$a$1:$a$2>0,OFFSET(A1,RAND()*2,0))${TRAILING}`].forEach((formula) =>
      assert.deepEqual(measured(formula), ["1|0.3", 1], formula),
    );
  });

  it("reads as before where it already drew once", () => {
    assert.deepEqual(measured(filter(EMPTY, "RAND()")), [1, 1]);
    assert.deepEqual(measured(`ROWS(${filter(EMPTY, "RAND()")})${TRAILING}`), ["1|0.8", 2]);
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "RAND()*2")}+0)`), [1, 1]);
    assert.deepEqual(measured(filter(EMPTY, "RAND()-2")), ["#REF!", 1]);
  });
});

const REF_FILTER = filter(EMPTY, "RAND()-2");
const DRAWN_FILTER = filter(EMPTY, "RAND()*2");

describe("a FILTER outside the held whole formulas reads as on main", () => {
  it("keeps the error its fallback resolves to for the readers around it", () => {
    [
      `COUNTBLANK(${REF_FILTER})`,
      `XLOOKUP(1,${REF_FILTER},A1)`,
      `COUNTBLANK(ROWS(${REF_FILTER}))`,
      `COUNTIF(ROWS(${REF_FILTER}),1)`,
      `XLOOKUP(1,A1,ROWS(${REF_FILTER}))`,
      `OFFSET(${REF_FILTER},0,0)`,
      `HAS(ROWS(${REF_FILTER}),1)`,
    ].forEach((formula) => assert.deepEqual(measured(formula), ["#REF!", 1], formula));
  });

  it("reads a formula the engine rewrote into a held form as before", () => {
    const trailing = (base: string, range: string, comparison: string): string =>
      `ROWS(FILTER(${range},${range}${comparison},OFFSET(${base},RAND()*2,0)))${TRAILING}`;
    assert.deepEqual(measured(trailing("A1", "B:B", ">0")), ["10|0.8", 2]);
    [trailing("@A1", "A1:A2", ">0"), trailing("SINGLE(A1:B1)", "A1:A2", ">0"), trailing("A1", "A1:A2", ">(0)")].forEach((formula) =>
      assert.deepEqual(measured(formula), ["2|0.8", 2], formula),
    );
  });

  it("reads the names a LET around it binds", () => {
    assert.deepEqual(measured(`LET(RAND,LAMBDA(1),${DRAWN_FILTER})`), [21, 0]);
    // A LAMBDA call draws its drawing argument as LET binds it, used or not (test_lambdaArgumentDrawnOnce.ts).
    assert.deepEqual(measured(`LET(OFFSET,LAMBDA(x,y,z,7),${DRAWN_FILTER})`), [7, 1]);
    assert.deepEqual(measured(`LET(FILTER,LAMBDA(x,y,z,ISREF(z)),${DRAWN_FILTER})`), [true, 1]);
  });

  it("draws its fallback once per invocation of a LAMBDA, however the LAMBDA is spelled", () => {
    [`SUM(MAP({1,2},LAMBDA(x,${DRAWN_FILTER})))`, `SUM(MAP({1,2},LAMBDA (x,${DRAWN_FILTER})))`, `SUM(BYROW({1;2},LAMBDA (x,${DRAWN_FILTER})))`].forEach(
      (formula) => assert.deepEqual(measured(formula), [12, 2], formula),
    );
  });
});

describe("the engine's own spelling", () => {
  it("stays unknown, or a name, where a formula writes it", () => {
    assert.deepEqual(measured("LET.VALUE(-1)"), ["#NAME?", 0]);
    assert.deepEqual(measured("LET(LET.REF,3,LET.REF)"), [3, 0]);
  });
});

const DISPLACEMENTS = ["RAND()", "RAND()*2", "RAND()-2", "IF(TRUE,RAND())", "IF(TRUE,RAND()*2)", "RAND()<0.5"];
const WRAPPERS = ["@1", "ROWS(@1)", "ABS(@1+0)", "POWER(@1,@2)"];
const FALLBACKS = [OFFSET_FALLBACK, "A1:OFFSET(A1,@,0)", "OFFSET(A1,@,0):A3"];
const GENERATED_FORMULAS = 60;
const baseSeed = Number(process.env["FILTER_OCCURRENCE_SEED"] ?? Date.now() % 1_000_000);

interface Part {
  readonly bound: string;
  readonly displacement: string;
  readonly fallback: string;
}

/** `wrapper` with its places filled by FILTER calls over each part's bound and the displacement `displacementOf` gives. */
const filled = (wrapper: string, parts: readonly Part[], displacementOf: (part: Part, at: number) => string): string =>
  parts.reduce((text, part, at) => text.replace(`@${at + 1}`, filter(part.bound, displacementOf(part, at), part.fallback)), wrapper);

/** The LET name binding the draw of the fallback at `at`: letters only, so no name reads as a cell. */
const drawnName = (at: number): string => `draw${"ab".charAt(at)}`;

/** The formula with each fallback FILTER reads bound by LET in the order written, and each it never reads written as 0. */
function writtenOrder(wrapper: string, parts: readonly Part[], trailing: string): string {
  const read = parts.flatMap(({ bound, displacement }, at) => (bound === EMPTY ? [`${drawnName(at)},${displacement}`] : []));
  const body = `${filled(wrapper, parts, ({ bound }, at) => (bound === EMPTY ? drawnName(at) : "0"))}${trailing}`;
  return read.length === 0 ? body : `LET(${read.join(",")},${body})`;
}

const ERROR_ANSWERS: readonly unknown[] = SPREADSHEET_ERRORS;

/** `formula` answers as `oracle` and draws as often; where the answer is an error, which stops an operator before it
 *  draws its later operands while the oracle drew every fallback first, it draws no more. */
function assertWrittenOrder(formula: string, oracle: string, script: readonly number[]): void {
  const [[value, draws], [expected, expectedDraws]] = [measured(formula, script), measured(oracle, script)];
  const message = `seed ${baseSeed}: ${formula}`;
  assert.deepEqual(value, expected, message);
  if (ERROR_ANSWERS.includes(expected)) assert.ok(draws <= expectedDraws, message);
  else assert.equal(draws, expectedDraws, message);
}

describe(`fallbacks FILTER reads draw in the order written, those it does not read draw nothing (seed ${baseSeed})`, () => {
  it("over generated wrappers, fallbacks and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const wrapper = pick(random, WRAPPERS);
      const fallbacks = wrapper.includes("@2") ? [OFFSET_FALLBACK] : FALLBACKS;
      const parts = (wrapper.includes("@2") ? [0, 1] : [0]).map(() => ({
        bound: pick(random, [KEPT, EMPTY]),
        displacement: pick(random, DISPLACEMENTS),
        fallback: pick(random, fallbacks),
      }));
      const trailing = parts.every(({ fallback }) => fallback === OFFSET_FALLBACK) ? pick(random, ["", TRAILING]) : "";
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const formula = `${filled(wrapper, parts, ({ displacement }) => displacement)}${trailing}`;
      assertWrittenOrder(formula, writtenOrder(wrapper, parts, trailing), script);
    });
  });
});
