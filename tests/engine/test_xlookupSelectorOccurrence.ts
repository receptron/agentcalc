// An XLOOKUP whose lookup value or modes draw (heldOccurrences.ts, #680) decides them first, in the order written, each
// once, as LET binds them, and holds its drawing if_not_found unread until a miss reads it: the selector draws before
// the fallback, whatever the order the arguments are written in. The generated check rerun with
// XLOOKUP_SELECTOR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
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

describe("a drawing lookup value or mode is decided before the fallback", () => {
  it("draws the lookup value first, a hit leaving the fallback undrawn", () => {
    assert.deepEqual(measured(`XLOOKUP(1+(RAND()>0.5)*98,${LOOKUP},OFFSET(A3,RAND(),0))${TRAILING}`), ["1|0.8", 2]);
    assert.deepEqual(measured(`XLOOKUP(RAND()*0+99,${LOOKUP},OFFSET(A1,RAND()*2,0))${TRAILING}`), ["11|0.6", 3]);
    assert.deepEqual(measured(`XLOOKUP("a"&RAND(),${LOOKUP},OFFSET(A1,RAND()*2,0))`), [11, 2]);
  });

  it("looks a drawn logical or text value up as itself, not as the number it would coerce to", () => {
    assert.deepEqual(measured("XLOOKUP(RAND()<1,A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))"), [11, 2]);
    assert.deepEqual(measured('XLOOKUP(RAND()*0+1&"",A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))'), [11, 2]);
    assert.deepEqual(measured("XLOOKUP(RAND()*0+1,A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))"), [2, 1]);
  });

  it("answers a drawn key's error, every selector drawn and the fallback not", () => {
    assert.deepEqual(measured("XLOOKUP(1/0&RAND(),A1:A2,B1:B2,OFFSET(A1,RAND()*2,0),RAND()*0,RAND()*0+1)"), ["#DIV/0!", 3]);
  });

  it("draws a mode before the fallback written ahead of it", () => {
    assert.deepEqual(measured(`XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0),RAND()*0)`), [11, 2]);
    assert.deepEqual(measured(`XLOOKUP(1,${LOOKUP},OFFSET(A1,RAND(),0),RAND()*0)${TRAILING}`), ["1|0.8", 2]);
  });

  it("leaves the fallback undrawn where a drawn mode fails", () => {
    assert.deepEqual(measured(`XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND(),0),RAND()*0+5)`), ["#VALUE!", 1]);
  });

  it("reads the fallback as the reference it names", () => {
    assert.deepEqual(measured(`ROW(XLOOKUP(RAND()*0+99,${LOOKUP},OFFSET(A1,IF(TRUE,RAND()*2),0)))`), [2, 2]);
    assert.deepEqual(measured(`ISREF(XLOOKUP(RAND()*0+99,${LOOKUP},OFFSET(A1,IF(TRUE,RAND()),0)))`), [true, 2]);
  });

  it("draws each selector once where the formula around it is evaluated again", () => {
    assert.deepEqual(measured(`ABS(XLOOKUP(RANDBETWEEN(1,2)*10-9,${LOOKUP},OFFSET(A1,RAND()*2,0),(RAND()<0.5)*-1)+0)`), [1, 2]);
  });

  it("shares a drawn mode and the fallback among lifted keys", () => {
    assert.deepEqual(measured(`SUM(XLOOKUP(A2:A3,${LOOKUP},OFFSET(A1,RAND()*2,0),RAND()*0))`), [22, 2]);
  });
});

describe("a draw's name written in quoted text", () => {
  it("is no selector, so two lookups in POWER keep their held fallbacks", () => {
    const quoted = (key: string): string =>
      `POWER(XLOOKUP(1,A1:A2,B1:B2,A1:OFFSET(A1,RAND()*2,0)),XLOOKUP(${key},A1:A2,B1:B2,OFFSET(A1,RAND()*2,0)))${TRAILING}`;
    assert.deepEqual(measured(quoted('"RAND()"'), [0.3, 0.8, 0.6]), ["2|0.8", 2]);
    assert.deepEqual(measured(quoted('"RAND()"'), [0.3, 0.8, 0.6]), measured(quoted('"RANDO"'), [0.3, 0.8, 0.6]));
  });
});

describe("a drawing selector outside the held formulas reads as on main", () => {
  it("keeps main's order where another lookup is beside it, or the reader around it is not one held", () => {
    [
      [`POWER(XLOOKUP(RAND()*0+99,${LOOKUP},OFFSET(A1,RAND()*2,0)),XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0)))`, 11, 3],
      [`IF(TRUE,XLOOKUP(RAND()*0+99,${LOOKUP},OFFSET(A1,RAND()*2,0)))`, 1, 2],
      ["XLOOKUP(1+((RAND()*0.5)),A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))", 1, 2],
    ].forEach(([formula, value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });

  // A cell's formula is held only as it is evaluated as written (writtenAs): one the calculator rewrites is not.
  it("keeps main's order where the calculator rewrites the formula it reads", () => {
    [
      ["XLOOKUP(1+(RAND()*0.5),A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))", 1, 2],
      ["XLOOKUP(RAND()*0+1.1234567890123456,A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))", 1, 2],
      ["SUM(XLOOKUP(RAND()*0+99,A1:A2,B1:B2,A1 : OFFSET(A1,RAND()*2,0)))", 1, 2],
      ['XLOOKUP("a\\b"&RAND(),A1:A2,B1:B2,OFFSET(A1,RAND()*2,0))', 1, 2],
      [`ROW(XLOOKUP(1+(RAND()*0),${LOOKUP},OFFSET(A1,RAND()*2,0)))`, "#VALUE!", 2],
      [`FILTER(A1:A2,A1:A2>1.1234567890123456,OFFSET(A1,RAND(),0))${TRAILING}`, "11|0.8", 2],
      [`XLOOKUP(1.0000000000000001,A1:A2,B1:B2,A1:OFFSET(A1,RAND(),0))${TRAILING}`, "2|0.8", 2],
      [`XLOOKUP(99,${LOOKUP},OFFSET(A1,RAND()*2,0),"RAND()")`, "#VALUE!", 1],
    ].forEach(([formula, value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });
});

const KEYS = ["1", "99", "A2", "RAND()*0+1", "RAND()*0+99", "1+(RAND()>0.5)*98", "RANDBETWEEN(1,2)*10-9", "(RAND()<0.5)*10+1", "A1+(RAND()>0.5)*10"];
const MATCH_MODES = ["", "0", "RAND()*0", "(RAND()<0.5)*-1", "RANDBETWEEN(-1,1)", "RAND()*0+5"];
const SEARCH_MODES = ["", "1", "-1", "(RAND()<0.5)*2-1", "RANDBETWEEN(1,2)"];
const DISPLACEMENTS = ["RAND()", "RAND()*2", "RAND()-2", "IF(TRUE,RAND())", "IF(TRUE,RAND()*2)"];
const FALLBACKS = ["OFFSET(A1,@,0)", "OFFSET(A11,@,0)", "OFFSET(A1,@,0):A3", "A1:OFFSET(A1,@,0)"];
const WRAPPERS = ["@", '@&"x"', "ISREF(@)", "ISBLANK(@)", "ROW(@)", "ROWS(@)", "SUM(@)", "ABS(@+0)"];
const GENERATED_FORMULAS = 40;
const SCRIPT_LENGTH = 6;
const baseSeed = Number(process.env["XLOOKUP_SELECTOR_SEED"] ?? Date.now() % 1_000_000);
const ERROR_ANSWERS: readonly unknown[] = SPREADSHEET_ERRORS;
const MISSED = "MISSED";

/** A drawn value written as the literal it reads as. */
function literal(value: string): string {
  if (/^(?:TRUE|FALSE)$/i.test(value)) return value.toUpperCase();
  return /^-?[\d.]+(?:E[-+]?\d+)?$/i.test(value) ? String(Number(value)) : JSON.stringify(value);
}

interface Lookup {
  readonly key: string;
  readonly modes: readonly string[];
  readonly fallback: string;
}

/** The XLOOKUP over `lookup` with its key and modes as given and its fallback moved by `displacement`. */
const written = ({ fallback }: Lookup, key: string, modes: readonly string[], displacement: string): string =>
  `XLOOKUP(${[key, LOOKUP, fallback.replace("@", displacement), ...modes].join(",")})`;

/** The values `formula`'s `&"|"&`-joined parts draw under `script`, each as its literal. */
const drawnLiterals = (parts: readonly string[], script: readonly number[]): string[] =>
  String(measured(parts.map((part) => `(${part})`).join('&"|"&'), script)[0])
    .split("|")
    .map(literal);

/** The formula drawing the key and modes first, in the order written, then the displacement where the lookup misses,
 *  and reading the lookup with each written as the value it drew. */
function selectorFirst(wrap: (call: string) => string, lookup: Lookup, displacement: string, script: readonly number[]): string {
  const selectors = [lookup.key, ...lookup.modes];
  const [key = "", ...modes] = drawnLiterals(selectors, script);
  const misses = measured(written({ ...lookup, fallback: `"${MISSED}"` }, key, modes, ""), script)[0] === MISSED;
  const drawn = misses ? [...selectors, displacement] : selectors;
  const value = misses ? (drawnLiterals(drawn, script).at(-1) ?? "") : "0";
  return `IF(LEN(${drawn.map((part) => `(${part})`).join('&"|"&')})>=0,${wrap(written(lookup, key, modes, value))})`;
}

/** `formula` answers as `oracle` and draws as often; where the answer is an error, which may stop a later draw, no more. */
function assertSelectorFirst(formula: string, oracle: string, script: readonly number[]): void {
  const [[value, draws], [expected, expectedDraws]] = [measured(formula, script), measured(oracle, script)];
  const message = `seed ${baseSeed}: ${formula}`;
  assert.deepEqual(value, expected, message);
  if (ERROR_ANSWERS.includes(expected)) assert.ok(draws <= expectedDraws, message);
  else assert.equal(draws, expectedDraws, message);
}

/** Generated match and search modes, a search mode written only after a match mode. */
function generatedModes(random: () => number): string[] {
  const [match, search] = [pick(random, MATCH_MODES), pick(random, SEARCH_MODES)];
  if (search === "") return match === "" ? [] : [match];
  return [match === "" ? "0" : match, search];
}

describe(`a lookup draws its selectors first, then the fallback a miss reads (seed ${baseSeed})`, () => {
  it("over generated wrappers, keys, modes, fallbacks and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const wrapper = pick(random, WRAPPERS);
      const lookup: Lookup = { key: pick(random, KEYS), modes: generatedModes(random), fallback: pick(random, FALLBACKS) };
      const displacement = pick(random, DISPLACEMENTS);
      // ROW reads a fallback's error ahead, which stops a later draw, so a formula beside one is not held.
      const trailing = wrapper.startsWith("ROW(") ? "" : pick(random, ["", TRAILING]);
      const script = Array.from({ length: SCRIPT_LENGTH }, () => random());
      const wrap = (call: string): string => `${wrapper.replace("@", call)}${trailing}`;
      assertSelectorFirst(wrap(written(lookup, lookup.key, lookup.modes, displacement)), selectorFirst(wrap, lookup, displacement, script), script);
    });
  });
});
