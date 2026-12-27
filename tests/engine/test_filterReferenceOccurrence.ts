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

const filter = (bound: string, displacement: string): string => `FILTER(A1:A2,A1:A2>${bound},OFFSET(A1,${displacement},0))`;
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

  it("keeps the error a fallback resolves to for the call reading the FILTER", () => {
    assert.deepEqual(measured(`COUNTBLANK(${filter(EMPTY, "RAND()-2")})`), ["#REF!", 1]);
    assert.deepEqual(measured(`XLOOKUP(1,${filter(EMPTY, "RAND()-2")},A1)`), ["#REF!", 1]);
  });

  it("reads as before where it already drew once", () => {
    assert.deepEqual(measured(filter(EMPTY, "RAND()")), [1, 1]);
    assert.deepEqual(measured(`ROWS(${filter(EMPTY, "RAND()")})${TRAILING}`), ["1|0.8", 2]);
    assert.deepEqual(measured(`ABS(${filter(EMPTY, "RAND()*2")}+0)`), [1, 1]);
    assert.deepEqual(measured(filter(EMPTY, "RAND()-2")), ["#REF!", 1]);
  });
});

describe("a FILTER each invocation of a LAMBDA evaluates afresh", () => {
  it("draws its fallback once per invocation", () => {
    assert.deepEqual(measured(`SUM(MAP({1,2},LAMBDA(v,${filter(EMPTY, "RAND()*2")})))`), [12, 2]);
  });
});

describe("the engine's own spelling", () => {
  it("stays unknown, or a name, where a formula writes it", () => {
    assert.deepEqual(measured("LET.VALUE(-1)"), ["#NAME?", 0]);
    assert.deepEqual(measured("LET(LET.REF,3,LET.REF)"), [3, 0]);
  });
});

const DISPLACEMENTS = ["RAND()", "RAND()*2", "RAND()-2", "IF(TRUE,RAND())", "IF(TRUE,RAND()*2)", "RAND()<0.5"];
const WRAPPERS = ["POWER(@1,@2)", '@1&"|"&@2', "ROWS(@1)+ROWS(@2)", "SUM(@1,@2)", 'ABS(@1+0)&"|"&ABS(@2+0)', "MAX(@1)-MIN(@2)"];
const GENERATED_FORMULAS = 60;
const baseSeed = Number(process.env["FILTER_OCCURRENCE_SEED"] ?? Date.now() % 1_000_000);

interface Part {
  readonly bound: string;
  readonly displacement: string;
}

/** `wrapper` with its places filled by FILTER calls over each part's bound and the displacement `displacementOf` gives. */
const filled = (wrapper: string, parts: readonly Part[], displacementOf: (part: Part, at: number) => string): string =>
  parts.reduce((text, part, at) => text.replace(`@${at + 1}`, filter(part.bound, displacementOf(part, at))), wrapper);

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
      const parts = [0, 1].map(() => ({ bound: pick(random, [KEPT, EMPTY]), displacement: pick(random, DISPLACEMENTS) }));
      const trailing = pick(random, ["", TRAILING]);
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const formula = `${filled(wrapper, parts, ({ displacement }) => displacement)}${trailing}`;
      assertWrittenOrder(formula, writtenOrder(wrapper, parts, trailing), script);
    });
  });
});
