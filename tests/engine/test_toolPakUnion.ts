// An Analysis ToolPak function reads its arguments as values, not references, so a union (`(A1,B1)`)
// given to one answers #VALUE! wherever it stands, while one bracketed area reads as that area.
// The generated check: a ToolPak list function over plain cells and one union at a random place
// answers #VALUE!, and the same call with one area in brackets answers as without them.
// Rerun with TOOLPAK_UNION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { isToolPakFunction } from "../../src/engine/emptyArgumentRefusal.ts";
import { readsUnionAreas } from "../../src/engine/unionArguments.ts";

const LIST_FUNCTIONS = ["GCD", "LCM", "MULTINOMIAL", "IMSUM", "IMPRODUCT"];
// Past any function's leading arguments, where NPV and SUBTOTAL read value lists.
const PAST_LEADING_ARGUMENTS = 254;
const SIZE = 4;
// Small positive whole numbers keep GCD, LCM and MULTINOMIAL away from their own limits.
const LARGEST_CELL = 6;
const ROUNDS = 60;
const MOST_PLAIN_ARGUMENTS = 3;
const MOST_EXTRA_AREAS = 2;

const ROWS = [
  [4, 6],
  [8, 2],
];

describe("a union given to an Analysis ToolPak function", () => {
  it("is never read area by area, at any place", () => {
    const toolPak = functionRegistry
      .getAllFunctions()
      .map((definition) => definition.name)
      .filter(isToolPakFunction);
    assert.ok(LIST_FUNCTIONS.every((name) => toolPak.includes(name)));
    const readers = toolPak.filter((name) => [0, 1, PAST_LEADING_ARGUMENTS].some((place) => readsUnionAreas(name, place)));
    assert.deepEqual(readers, []);
  });

  it("answers #VALUE!, as Excel's recorded GCD, LCM, MULTINOMIAL, IMSUM and IMPRODUCT do", () => {
    LIST_FUNCTIONS.forEach((name) => {
      assert.equal(valueBelow(ROWS, `=${name}((A1,B1))`), "#VALUE!", name);
      assert.equal(valueBelow(ROWS, `=${name}(A2,(A1:A2,B1))`), "#VALUE!", name);
      assert.equal(valueBelow(ROWS, `=${name}(LET(u,(A1,B1),u))`), "#VALUE!", name);
    });
  });

  it("reads one bracketed area as that area", () => {
    assert.equal(valueBelow(ROWS, "=GCD((A1:B1))"), 2);
    assert.equal(valueBelow(ROWS, "=LCM(A2,(A1:B1))"), 24);
  });

  it("keeps a union read by the native list functions", () => {
    assert.equal(valueBelow(ROWS, "=SUM((A1,B1))"), 10);
    assert.equal(valueBelow(ROWS, "=PRODUCT(A2,(A1,B1))"), 192);
  });
});

const cell = (random: Random): string => `${indexToColumn(Math.floor(random() * SIZE))}${1 + Math.floor(random() * SIZE)}`;
const area = (random: Random): string => (random() < 0.5 ? cell(random) : `${cell(random)}:${cell(random)}`);
const plainArguments = (random: Random): string[] => Array.from({ length: Math.floor(random() * MOST_PLAIN_ARGUMENTS) }, () => area(random));

/** A call of `name` with plain arguments and `inserted` at a random place among them. */
function callWith(random: Random, name: string, inserted: string): { call: string; plain: string[]; at: number } {
  const plain = plainArguments(random);
  const at = Math.floor(random() * (plain.length + 1));
  const args = [...plain.slice(0, at), inserted, ...plain.slice(at)];
  return { call: `=${name}(${args.join(",")})`, plain, at };
}

const baseSeed = Number(process.env["TOOLPAK_UNION_SEED"] ?? Date.now() % 1_000_000);

describe(`a union given to a ToolPak list function, generated (seed ${baseSeed})`, () => {
  it("answers #VALUE!, and one bracketed area answers as without the brackets", () => {
    const random = seededRandom(baseSeed);
    const grid = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 1 + Math.floor(random() * LARGEST_CELL)));
    Array.from({ length: ROUNDS }).forEach(() => {
      const name = pick(random, LIST_FUNCTIONS);
      const union = `(${Array.from({ length: 2 + Math.floor(random() * MOST_EXTRA_AREAS) }, () => area(random)).join(",")})`;
      const { call } = callWith(random, name, union);
      assert.equal(valueBelow(grid, call), "#VALUE!", `seed ${baseSeed}: ${call}`);
      const single = area(random);
      const { call: bracketed, plain, at } = callWith(random, name, `(${single})`);
      const bare = `=${name}(${[...plain.slice(0, at), single, ...plain.slice(at)].join(",")})`;
      assert.equal(valueBelow(grid, bracketed), valueBelow(grid, bare), `seed ${baseSeed}: ${bracketed}`);
    });
  });
});
