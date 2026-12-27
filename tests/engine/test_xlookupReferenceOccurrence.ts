// A drawing reference in XLOOKUP's if_not_found is held unread (heldOccurrences.ts, #680): it draws nothing where the
// lookup finds its value, and where nothing is found it is resolved once, in its turn, and read as the reference it is.
// The generated check rerun with XLOOKUP_OCCURRENCE_SEED=<seed>.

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
const xlookup = (key: string, displacement: string, fallback = OFFSET_FALLBACK): string => `XLOOKUP(${key},A1:A2,A1:A2,${fallback.replace("@", displacement)})`;
const [FOUND, MISSED] = ["1", "99"];
const TRAILING = '&"|"&RAND()';

describe("a fallback XLOOKUP does not read draws nothing", () => {
  it("answers the value found, a later draw taking the first value", () => {
    assert.deepEqual(measured(`${xlookup(FOUND, "", "OFFSET(A1,RAND(),0):A3")}${TRAILING}`), ["1|0.3", 1]);
    assert.deepEqual(measured(`${xlookup(FOUND, "", 'INDIRECT("A"&RANDBETWEEN(3,3))')}${TRAILING}`), ["1|0.3", 1]);
    assert.deepEqual(measured(`${xlookup(FOUND, "", "A1:INDEX(A1:A12,RANDBETWEEN(3,3))")}${TRAILING}`), ["1|0.3", 1]);
    assert.deepEqual(measured(`ROWS(${xlookup(FOUND, "", "OFFSET(A1,RAND()-2,0):A3")})`), [1, 0]);
  });
});

describe("a fallback XLOOKUP reads is resolved once and read as a reference", () => {
  it("answers the reference it names", () => {
    assert.deepEqual(measured(`ISREF(${xlookup(MISSED, "IF(TRUE,RAND())")})`), [true, 1]);
    assert.deepEqual(measured(`ROW(${xlookup(MISSED, "IF(TRUE,RAND()*2)")})`), [1, 1]);
    assert.deepEqual(measured(`ISBLANK(${xlookup(MISSED, "IF(TRUE,RAND())", "OFFSET(A11,@,0)")})`), [true, 1]);
    assert.deepEqual(measured(`SUM(${xlookup(MISSED, "", "OFFSET(A1,RAND(),0):A3")})`), [33, 1]);
    assert.deepEqual(measured(`ROWS(${xlookup(MISSED, "", "A1:OFFSET(A1,IF(TRUE,RAND()*0+2),0)")})`), [3, 1]);
    assert.deepEqual(measured(`ROWS(${xlookup(MISSED, "", 'A1:INDIRECT("A"&RANDBETWEEN(3,3))')})`), [3, 1]);
    assert.deepEqual(measured(`ISREF(${xlookup(MISSED, "", 'INDIRECT("A"&RANDBETWEEN(3,3))')})`), [true, 1]);
    assert.deepEqual(measured(`${xlookup(MISSED, "IF(TRUE,RAND())", "OFFSET(A11,@,0)")}&"x"`), ["x", 1]);
    assert.deepEqual(measured(`ROWS(${xlookup(MISSED, "RAND()-2")})`), ["#REF!", 1]);
  });

  it("draws once where the formula around it is evaluated again", () => {
    assert.deepEqual(measured(`ABS(${xlookup(MISSED, "IF(TRUE,RAND()*2)")}+0)`), [1, 1]);
    assert.deepEqual(measured(`ABS(${xlookup(MISSED, "IF(TRUE,RAND()*2)")}+0)${TRAILING}`), ["1|0.8", 2]);
  });

  it("gives two fallbacks written alike a draw each, in the order written", () => {
    assert.deepEqual(measured(`POWER(${xlookup(MISSED, "RAND()*2")},${xlookup(MISSED, "RAND()*2")})`), [1, 2]);
    assert.deepEqual(measured(`POWER(${xlookup(MISSED, "IF(TRUE,RAND()*2)")},${xlookup(MISSED, "IF(TRUE,RAND()*2)")})`), [1, 2]);
  });
});

const LOOKUP = "A1:A2,A1:A2";

describe("an XLOOKUP outside the held formulas reads as on main", () => {
  it("keeps main's draws where the formula is not one of the held forms", () => {
    [
      [`ROW(XLOOKUP(1,${LOOKUP},OFFSET(A1,RAND(),0):A3))${TRAILING}`, "1|0.8", 2],
      [`IF(TRUE,XLOOKUP(1,${LOOKUP},OFFSET(A1,RAND(),0):A3))${TRAILING}`, "1|0.8", 2],
      [`SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,${LOOKUP},OFFSET(A1,RAND(),0)))))`, 2, 2],
      [`XLOOKUP(1+(RAND()>0.5)*98,${LOOKUP},OFFSET(A3,RAND(),0))${TRAILING}`, "21|0.6", 3],
      [`XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0),RAND()*0)`, 1, 2],
      [`COUNTBLANK(XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()-2,0)))`, "#REF!", 1],
    ].forEach(([formula, value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });

  it("reads the names a LET around it binds", () => {
    assert.deepEqual(measured(`LET(RAND,LAMBDA(1),XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0)))`), [21, 0]);
    assert.deepEqual(measured(`LET(XLOOKUP,LAMBDA(a,b,c,d,ISREF(d)),XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0)))`), [true, 1]);
  });
});

const DISPLACEMENTS = ["RAND()", "RAND()*2", "RAND()-2", "IF(TRUE,RAND())", "IF(TRUE,RAND()*2)", "RAND()<0.5"];
const POSITIONS = ["RANDBETWEEN(1,3)", "RANDBETWEEN(0,2)", "RAND()*3"];
const WRAPPERS = ["@1", '@1&"x"', "ISREF(@1)", "ISBLANK(@1)", "ROW(@1)", "ROWS(@1)", "SUM(@1)", "ABS(@1+0)", "POWER(@1,@2)"];
const FALLBACKS = [OFFSET_FALLBACK, "OFFSET(A11,@,0)", "A1:OFFSET(A1,@,0)", "OFFSET(A1,@,0):A3", 'INDIRECT("A"&@)', 'INDIRECT("A"&@):A1', "A2:INDEX(A1:A12,@)"];
const KEYS = [FOUND, "11", MISSED, "A2", "A1+98"];
const GENERATED_FORMULAS = 60;
const baseSeed = Number(process.env["XLOOKUP_OCCURRENCE_SEED"] ?? Date.now() % 1_000_000);

interface Part {
  readonly key: string;
  readonly displacement: string;
  readonly fallback: string;
}

/** Whether the lookup of `key` finds nothing, so its fallback is read. */
const misses = (key: string): boolean => key === MISSED || key === "A1+98";

/** `wrapper` with its places filled by XLOOKUP calls over each part's key and the displacement `displacementOf` gives. */
const filled = (wrapper: string, parts: readonly Part[], displacementOf: (part: Part, at: number) => string): string =>
  parts.reduce((text, part, at) => text.replace(`@${at + 1}`, xlookup(part.key, displacementOf(part, at), part.fallback)), wrapper);

/** A drawn value written as the literal it reads as. */
const literal = (value: string): string => (/^(?:TRUE|FALSE)$/i.test(value) ? value.toUpperCase() : String(Number(value)));

/** The formula drawing, first, each displacement a missed lookup reads, in the order written, then reading each such
 *  fallback with its displacement written as the value it drew, and each fallback it never reads with 0. */
function writtenOrder(wrapper: string, parts: readonly Part[], trailing: string, script: readonly number[]): string {
  const read = parts.flatMap(({ key, displacement }) => (misses(key) ? [`(${displacement})`] : []));
  if (read.length === 0) return `${filled(wrapper, parts, () => "0")}${trailing}`;
  const drawn = read.join('&"|"&');
  const values = String(measured(drawn, script)[0]).split("|");
  const drawnValue = (): string => literal(values.shift() ?? "");
  return `IF(LEN(${drawn})>=0,${filled(wrapper, parts, ({ key }) => (misses(key) ? drawnValue() : "0"))}${trailing})`;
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

/** A part over a generated key and fallback, its displacement drawn as that fallback is moved. */
function generatedPart(random: () => number, fallbacks: readonly string[]): Part {
  const fallback = pick(random, fallbacks);
  const displacements = fallback.includes("OFFSET") ? DISPLACEMENTS : POSITIONS;
  return { key: pick(random, KEYS), displacement: pick(random, displacements), fallback };
}

describe(`fallbacks XLOOKUP reads draw in the order written, those it does not read draw nothing (seed ${baseSeed})`, () => {
  it("over generated wrappers, keys, fallbacks and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const wrapper = pick(random, WRAPPERS);
      const parts = (wrapper.includes("@2") ? [0, 1] : [0]).map(() => generatedPart(random, wrapper.includes("@2") ? [OFFSET_FALLBACK] : FALLBACKS));
      // ROW reads a fallback's error ahead, which stops a later draw, so a formula beside one is not held.
      const trailing = wrapper.startsWith("ROW(") ? "" : pick(random, ["", TRAILING]);
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const formula = `${filled(wrapper, parts, ({ displacement }) => displacement)}${trailing}`;
      assertWrittenOrder(formula, writtenOrder(wrapper, parts, trailing, script), script);
    });
  });
});
