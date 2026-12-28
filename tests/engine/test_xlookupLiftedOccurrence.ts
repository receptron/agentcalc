// An XLOOKUP lifted over a written range of keys holds its drawing if_not_found once for every key (heldOccurrences.ts,
// #680): no key missing draws nothing, and the keys that miss share the one reference it resolves to, drawn in its turn.
// The generated check rerun with XLOOKUP_LIFTED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledAnswer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const [BLOCK_ROWS, BLOCK_COLS] = [3, 2];
type Block = (CellValue | null)[][];
const measured = (formula: string, script: readonly number[] = SCRIPT): [Block, number] => {
  const { answer: block, draws } = withScriptedDraws(script, () => spilledAnswer(`=${formula}`, BLOCK_ROWS, BLOCK_COLS));
  return [block, draws];
};
/** A block whose first column holds `values` from the top, and nothing else. */
const column = (...values: CellValue[]): Block => Array.from({ length: BLOCK_ROWS }, (_, row) => [values[row] ?? null, null]);

const LOOKUP = "A1:A2,A1:A2";
const xlookup = (keys: string, fallback: string): string => `XLOOKUP(${keys},${LOOKUP},${fallback})`;
const [PLAIN, DRAWN_IF] = ["OFFSET(A1,RAND()*2,0)", "OFFSET(A1,IF(TRUE,RAND()*2),0)"];
const [ALL_FOUND, SOME_FOUND, NONE_FOUND] = ["A1:A2", "A2:A3", "A3:A4"];
const TRAILING = '&"|"&RAND()';

describe("a fallback lifted over keys is drawn once, only where a key misses", () => {
  it("sums each key's value, the missed keys reading the one fallback", () => {
    [PLAIN, DRAWN_IF].forEach((fallback) => {
      assert.deepEqual(measured(`SUM(${xlookup(ALL_FOUND, fallback)})`), [column(12), 0], fallback);
      assert.deepEqual(measured(`SUM(${xlookup(SOME_FOUND, fallback)})`), [column(12), 1], fallback);
      assert.deepEqual(measured(`SUM(${xlookup(NONE_FOUND, fallback)})`), [column(2), 1], fallback);
    });
  });

  it("spills each key's value", () => {
    [PLAIN, DRAWN_IF].forEach((fallback) => {
      assert.deepEqual(measured(xlookup(ALL_FOUND, fallback)), [column(1, 11), 0], fallback);
      assert.deepEqual(measured(xlookup(SOME_FOUND, fallback)), [column(11, 1), 1], fallback);
      assert.deepEqual(measured(xlookup(NONE_FOUND, fallback)), [column(1, 1), 1], fallback);
    });
    assert.deepEqual(measured(`${xlookup(ALL_FOUND, PLAIN)}${TRAILING}`), [column("1|0.3", "11|0.3"), 1]);
    assert.deepEqual(measured(`${xlookup(SOME_FOUND, PLAIN)}${TRAILING}`), [column("11|0.8", "1|0.8"), 2]);
  });

  it("shares a fallback's error or blank among the keys that miss", () => {
    assert.deepEqual(measured(xlookup(SOME_FOUND, "OFFSET(A1,RAND()-2,0)")), [column(11, "#REF!"), 1]);
    assert.deepEqual(measured(xlookup(NONE_FOUND, "OFFSET(A1,RAND()-2,0)")), [column("#REF!", "#REF!"), 1]);
    assert.deepEqual(measured(xlookup(NONE_FOUND, "A1:OFFSET(A1,RAND()-2,0)"), [0.8, 0.3]), [column("#REF!", "#REF!"), 1]);
    assert.deepEqual(measured(`${xlookup(NONE_FOUND, "OFFSET(A11,IF(TRUE,RAND()),0)")}&"x"`), [column("x", "x"), 1]);
  });
});

describe("a lifted XLOOKUP beside another held call reads as on main", () => {
  it("keeps main's order, where the lifted call's sibling is read ahead of it", () => {
    const sibling = xlookup("99", PLAIN);
    assert.deepEqual(measured(`POWER(${xlookup(SOME_FOUND, "OFFSET(A1,RAND()<0.5,0)")},${sibling})`, [0.65, 0.34]), [column(285311670611, 285311670611), 2]);
  });
});

const DISPLACEMENTS = ["RAND()", "RAND()*2", "RAND()-2", "IF(TRUE,RAND())", "IF(TRUE,RAND()*2)", "RAND()<0.5"];
const POSITIONS = ["RANDBETWEEN(1,3)", "RANDBETWEEN(0,2)", "RAND()*3"];
const WRAPPERS = ["@", '@&"x"', "ISREF(@)", "ISBLANK(@)", "ROW(@)", "ROWS(@)", "SUM(@)", "ABS(@+0)"];
const FALLBACKS = [
  "OFFSET(A1,@,0)",
  "OFFSET(A11,@,0)",
  "A1:OFFSET(A1,@,0)",
  "OFFSET(A1,@,0):A3",
  'INDIRECT("A"&@)',
  'INDIRECT("A"&@):A1',
  "A2:INDEX(A1:A12,@)",
];
const KEYS = [ALL_FOUND, SOME_FOUND, NONE_FOUND, "A11:A12", "A1:B1", "A1:B2", "$A$2:$A$3"];
const MODES = ["", ",0", ",0,-1"];
const GENERATED_FORMULAS = 40;
const baseSeed = Number(process.env["XLOOKUP_LIFTED_SEED"] ?? Date.now() % 1_000_000);

/** A drawn value written as the literal it reads as. */
const literal = (value: string): string => (/^(?:TRUE|FALSE)$/i.test(value) ? value.toUpperCase() : String(Number(value)));

/** The formula drawing the fallback's displacement first, where a key misses, then reading the lookup with it written as
 *  the value it drew; with 0 written where every key is found. */
function writtenOrder(write: (displacement: string) => string, displacement: string, keys: string, script: readonly number[]): string {
  if (keys === ALL_FOUND) return write("0");
  const [[[drawn]]] = measured(`(${displacement})&""`, script);
  return `IF(LEN(${displacement})>=0,${write(literal(String(drawn)))})`;
}

const ERROR_ANSWERS: readonly unknown[] = SPREADSHEET_ERRORS;

/** `formula` spills as `oracle` and draws as often; where it answers an error, which may stop a later draw, no more. */
function assertWrittenOrder(formula: string, oracle: string, script: readonly number[]): void {
  const [[block, draws], [expected, expectedDraws]] = [measured(formula, script), measured(oracle, script)];
  const message = `seed ${baseSeed}: ${formula}`;
  assert.deepEqual(block, expected, message);
  if (expected.flat().some((value) => ERROR_ANSWERS.includes(value))) assert.ok(draws <= expectedDraws, message);
  else assert.equal(draws, expectedDraws, message);
}

describe(`a lifted XLOOKUP draws its fallback once, in its turn, where a key misses (seed ${baseSeed})`, () => {
  it("over generated wrappers, keys, modes, fallbacks and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const [wrapper, keys, modes, fallback] = [pick(random, WRAPPERS), pick(random, KEYS), pick(random, MODES), pick(random, FALLBACKS)];
      const displacement = pick(random, fallback.includes("OFFSET") ? DISPLACEMENTS : POSITIONS);
      // ROW reads a fallback's error ahead, which stops a later draw, so a formula beside one is not held.
      const trailing = wrapper.startsWith("ROW(") ? "" : pick(random, ["", TRAILING]);
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const write = (drawn: string): string => `${wrapper.replace("@", `XLOOKUP(${keys},${LOOKUP},${fallback.replace("@", drawn)}${modes})`)}${trailing}`;
      assertWrittenOrder(write(displacement), writtenOrder(write, displacement, keys, script), script);
    });
  });
});
