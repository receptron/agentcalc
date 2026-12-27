// A FILTER's if_empty or an XLOOKUP's if_not_found calculated from drawing references (heldFallbackResult.ts, #680),
// such as `SUM(OFFSET(A1,RAND(),0))`, is held whole and calculated once, where its call reads it: unread by a call that
// finds something, and in its turn when a miss reads it. The generated check rerun with HELD_RESULT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, spilledAnswer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string, script: readonly number[] = SCRIPT): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};

const LOOKUP = "A1:A2,A1:A2";
const TRAILING = '&"|"&RAND()';
const xlookup = (key: string, fallback: string): string => `XLOOKUP(${key},${LOOKUP},${fallback})`;

describe("a fallback calculated from drawing references is held whole", () => {
  it("leaves it undrawn where the call finds something", () => {
    assert.deepEqual(measured(`${xlookup("1", "SUM(OFFSET(A1,RAND(),0))")}${TRAILING}`), ["1|0.3", 1]);
    assert.deepEqual(measured(`${xlookup("1", "OFFSET(A1,RAND()*2,0)*2")}${TRAILING}`), ["1|0.3", 1]);
    assert.deepEqual(measured("ROWS(FILTER(A1:A2,A1:A2>0,SUM(OFFSET(A1,RAND(),0))))"), [2, 0]);
    assert.deepEqual(measured('ABS(FILTER(A1:A2,A1:A2>0,COUNT(INDIRECT("A"&RANDBETWEEN(1,3))))+0)'), [1, 0]);
  });

  it("calculates it in its turn where a miss reads it, its references as an aggregate reads them", () => {
    assert.deepEqual(measured(`${xlookup("99", "SUM(OFFSET(A1,RAND()*2,0),3)")}${TRAILING}`), ["4|0.8", 2]);
    assert.deepEqual(measured(xlookup("99", "10-OFFSET(A1,RAND()*2,0)")), [9, 1]);
    assert.deepEqual(measured(xlookup("99", "PRODUCT(OFFSET(A11,RAND(),0),2)")), [2, 1]);
    assert.deepEqual(measured(xlookup("99", "COUNTA(A1:OFFSET(A1,RAND()*2,0),OFFSET(A1,RAND()-2,0))")), [2, 2]);
    assert.deepEqual(measured("FILTER(A1:A2,A1:A2>50,MIN(OFFSET(A1,RAND()*2,0),5))"), [1, 1]);
  });

  it("answers its value, or its error, to the reader around the call", () => {
    assert.deepEqual(measured(`ROWS(${xlookup("99", "AVERAGE(OFFSET(A11,RAND(),0))")})`), ["#DIV/0!", 1]);
    assert.deepEqual(measured(`ISREF(${xlookup("99", "SUM(OFFSET(A1,RAND(),0))")})`), [false, 1]);
  });

  it("resolves its references in the order written, a range's ends too", () => {
    const range = "OFFSET(A1,RAND()*2,0):OFFSET(B1,RAND()*4,0)";
    const script = [0.3, 0.8];
    assert.deepEqual(measured(xlookup("99", `SUM(${range})`), script), [132, 2]);
    assert.deepEqual(measured(`FILTER(A1:A2,A1:A2>50,SUM(${range}))`, script), [132, 2]);
    assert.deepEqual(measured(xlookup("99", "SUM(OFFSET(A1,RAND()*2,0),OFFSET(B1,RAND()*4,0))"), script), [33, 2]);
    assert.deepEqual(measured(xlookup("99", "SUM(OFFSET(A1,RAND()-2,0):OFFSET(B1,RAND()*4,0))"), script), ["#REF!", 1]);
    assert.deepEqual(measured(xlookup("99", "SUM(OFFSET(A1,IF(TRUE,RAND()*2),0):B3)"), script), [69, 1]);
  });

  it("spills a calculated table whole", () => {
    const spilled = withScriptedDraws(SCRIPT, () => spilledAnswer("=FILTER(A1:A2,A1:A2>50,OFFSET(A1:A3,RAND(),0)/2)", 3, 1));
    assert.deepEqual(spilled, { answer: [[0.5], [5.5], [10.5]], draws: 1 });
  });

  it("calculates it once where the formula around it is evaluated again, or among lifted keys", () => {
    assert.deepEqual(measured(`ABS(${xlookup("99", "MAX(OFFSET(A1,RAND()*2,0),A1:OFFSET(A1,RAND()*2,0))")}+0)`), [11, 2]);
    assert.deepEqual(measured(`SUM(${xlookup("A1:A3", "SUM(OFFSET(A1,RAND()*2,0))")})`), [13, 1]);
  });

  it("draws a drawn mode first, and a found sibling's fallback not at all", () => {
    assert.deepEqual(measured(`XLOOKUP(99,${LOOKUP},SUM(OFFSET(A1,RAND()*2,0)),RAND()*0)`), [11, 2]);
    const sum = "SUM(OFFSET(A1,RAND()*2,0))";
    assert.deepEqual(measured(`POWER(${xlookup("99", sum)},${xlookup("1", sum)})`), [1, 1]);
  });
});

describe("a calculated fallback outside the held forms reads as on main", () => {
  it("draws a fallback holding a draw of its own, references computed together, or a criteria function", () => {
    [
      [`${xlookup("1", "SUM(OFFSET(A1,RAND(),0),RAND())")}${TRAILING}`, "1|0.8", 2],
      [`${xlookup("1", "OFFSET(A1,RAND(),0)+OFFSET(A1,RAND(),0)")}${TRAILING}`, "1|0.6", 3],
      [`${xlookup("1", 'SUMIF(OFFSET(A1,RAND(),0),">0")')}${TRAILING}`, "1|0.8", 2],
    ].forEach(([formula, value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });
});

// RAND alone draws, so the oracle can split the script where the fallback's draws end (scriptedDraws.ts).
const REFERENCES = ["OFFSET(A1,RAND()*2,0)", "OFFSET(A1,RAND()-2,0)", "OFFSET(A11,RAND(),0)", "OFFSET(A1,0,IF(TRUE,RAND()*2))"];
const RANGES = ["A1:OFFSET(A1,RAND()*2,0)", "OFFSET(A1,RAND(),0):A3"];
const AGGREGATES = ["SUM(@)", "SUM(@,3)", "SUM(A2,@)", "SUM(@,#)", "AVERAGE(@)", "MIN(@,#)", "MAX(@)", "COUNT(@)", "COUNTA(@,#)", "PRODUCT(@,2)"];
const COMPUTED = ["@+1", "2*@", "@/2", "@-1", "10-@"];
const XLOOKUP_WRAPPERS = ["@", "ROWS(@)", "ABS(@+0)", "SUM(@)", '@&"x"', "ISREF(@)", "ISBLANK(@)"];
const FILTER_WRAPPERS = ["@", "ROWS(@)", "ABS(@+0)"];
const KEYS = ["1", "11", "99", "A2", '"x"'];
const FILTER_LIMITS = ["0", "5", "50"];
const FILTER_SHARE = 0.3;
const COMPUTED_SHARE = 0.5;
const GENERATED_FORMULAS = 40;
const SCRIPT_LENGTH = 6;
const baseSeed = Number(process.env["HELD_RESULT_SEED"] ?? Date.now() % 1_000_000);
const ERROR_ANSWERS: readonly unknown[] = SPREADSHEET_ERRORS;
const DRAW = "RAND()";

/** A generated calculated fallback: an aggregate over references and ranges, or a one-cell reference computed with a number. */
function generatedFallback(random: () => number): string {
  if (random() < COMPUTED_SHARE) return pick(random, COMPUTED).replace("@", pick(random, REFERENCES));
  const shape = pick(random, AGGREGATES);
  return shape.replace("@", pick(random, [...REFERENCES, ...RANGES])).replace("#", pick(random, [...REFERENCES, ...RANGES]));
}

interface GeneratedCall {
  readonly call: (fallback: string) => string;
  readonly misses: boolean;
  readonly wrappers: readonly string[];
  readonly trailings: readonly string[];
}

/** A generated FILTER or XLOOKUP around a fallback, whether it misses, and the forms it is held in. */
function generatedCall(random: () => number): GeneratedCall {
  if (random() < FILTER_SHARE) {
    const limit = pick(random, FILTER_LIMITS);
    return { call: (fallback) => `FILTER(A1:A2,A1:A2>${limit},${fallback})`, misses: limit === "50", wrappers: FILTER_WRAPPERS, trailings: [""] };
  }
  const key = pick(random, KEYS);
  return { call: (fallback) => xlookup(key, fallback), misses: !["1", "11", "A2"].includes(key), wrappers: XLOOKUP_WRAPPERS, trailings: ["", TRAILING] };
}

/** What the formula reads where its call reads the fallback only on a miss: the fallback's draws taken first, in the
 *  order written, under the script's first numbers, each written in as the number it drew; then the rest. */
function readOnlyOnMiss(wrap: (call: string) => string, generated: GeneratedCall, fallback: string, script: readonly number[]): [CellValue, number] {
  if (!generated.misses) return measured(wrap(generated.call("0")), script);
  const fallbackDraws = fallback.split(DRAW).length - 1;
  const drawn = fallback.split(DRAW).reduce((text, piece, at) => `${text}${String(script[at - 1] ?? 0)}${piece}`);
  const [answered, laterDraws] = measured(wrap(generated.call(drawn)), script.slice(fallbackDraws));
  return [answered, fallbackDraws + laterDraws];
}

describe(`a calculated fallback is calculated only where its call reads it (seed ${baseSeed})`, () => {
  it("over generated calls, wrappers, fallbacks and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const generated = generatedCall(random);
      const wrapper = pick(random, generated.wrappers);
      const fallback = generatedFallback(random);
      const trailing = wrapper.startsWith("ISREF(") ? "" : pick(random, generated.trailings);
      const script = Array.from({ length: SCRIPT_LENGTH }, () => random());
      const wrap = (call: string): string => `${wrapper.replace("@", call)}${trailing}`;
      const formula = wrap(generated.call(fallback));
      const [[value, draws], [expected, expectedDraws]] = [measured(formula, script), readOnlyOnMiss(wrap, generated, fallback, script)];
      const message = `seed ${baseSeed}: ${formula}`;
      assert.deepEqual(value, expected, message);
      if (ERROR_ANSWERS.includes(expected)) assert.ok(draws <= expectedDraws, message);
      else assert.equal(draws, expectedDraws, message);
    });
  });
});
