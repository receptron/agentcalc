// A table place of the array functions written empty (`=VSTACK(1,,2)`, `=SORT(,1)`, `=INDEX(,1)`) is one
// blank element, as LET binds a value written empty and as MAP reads its array written empty. No recording
// shows Excel's answer. The generated check compares each call with an empty table place against the same
// call reading a name LET bound empty; rerun one seed with EMPTY_TABLE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyArgumentsAsRead } from "../../src/engine/emptyArgumentRefusal.ts";
import { BLANK_ELEMENT_CALL } from "../../src/engine/blankElement.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("emptyArgumentsAsRead over table places", () => {
  it("writes the blank element in every place of VSTACK and HSTACK, and in the array of the others", () => {
    assert.deepEqual(emptyArgumentsAsRead("VSTACK", ["1", "", "2", " "]), ["1", BLANK_ELEMENT_CALL, "2", BLANK_ELEMENT_CALL]);
    assert.deepEqual(emptyArgumentsAsRead("HSTACK", ["", "1"]), [BLANK_ELEMENT_CALL, "1"]);
    ["SORT", "SORTBY", "INDEX", "TOCOL", "TAKE", "DROP", "EXPAND", "CHOOSEROWS", "UNIQUE", "FILTER", "ARRAY_CONSTRAIN"].forEach((name) =>
      assert.deepEqual(emptyArgumentsAsRead(name, ["", "1"]), [BLANK_ELEMENT_CALL, "1"], name),
    );
  });

  it("leaves the other places, written arguments and other functions as they are", () => {
    assert.deepEqual(emptyArgumentsAsRead("SORT", ["A1:A3", "", "-1"]), ["A1:A3", "", "-1"]);
    assert.deepEqual(emptyArgumentsAsRead("INDEX", ["A1:B2", "", "1"]), ["A1:B2", "", "1"]);
    assert.deepEqual(emptyArgumentsAsRead("TAKE", ["A1:B2", "", "1"]), ["A1:B2", "", "1"]);
    assert.deepEqual(emptyArgumentsAsRead("VSTACK", ['""', "0"]), ['""', "0"]);
    assert.deepEqual(emptyArgumentsAsRead("MMULT", ["1", ""]), ["1", ""]);
    assert.deepEqual(emptyArgumentsAsRead("TRANSPOSE", [""]), [""]);
  });
});

describe("an array function's table written empty", () => {
  it("reads as a blank, shown as 0, not as empty text", () => {
    assert.deepEqual(spilledBeside("=VSTACK(1,,2)", [[0]]), [[1], [0], [2]]);
    assert.deepEqual(spilledBeside("=HSTACK(,1)", [[0]]), [[0, 1]]);
    assert.equal(formulaValue("=TYPE(INDEX(VSTACK(1,,2),2))"), 1);
    assert.equal(formulaValue('=INDEX(VSTACK(1,,2),2)&"!"'), "0!");
    assert.equal(formulaValue("=SORT(,1)"), 0);
    assert.equal(formulaValue("=INDEX(,1)"), 0);
    assert.equal(formulaValue("=COUNT(SORT(,1))"), 1);
    assert.equal(formulaValue("=ISTEXT(INDEX(HSTACK(,1),1))"), false);
  });

  it("still reads empty text written there as text, and refuses where an empty table is refused", () => {
    assert.equal(formulaValue('=TYPE(INDEX(VSTACK(1,"",2),2))'), 2);
    assert.equal(formulaValue("=MMULT(1,)"), "#VALUE!");
  });
});

const DEFAULT_SEED = 20261208;
const SEED = Number(process.env["EMPTY_TABLE_SEED"] ?? DEFAULT_SEED);
const GENERATED_CASES = 200;
const TABLES = ["1", "{1;2}", "{1,2}", '"x"', "{1,2;3,4}", "TRUE"];
const READERS = ["", "COUNT(", "COUNTA(", "COUNTBLANK(", "ROWS(", "COLUMNS(", "SUM(", "ISBLANK(", "TYPE(", "LEN(", "N(", "CONCAT(", "ARRAYTOTEXT("];
const SUFFIXES = ["", '&"!"', "+0", '=""', "=0"];

type Call = (table: string, random: Random) => string;

/** Calls with their table place filled by `table`, one per way an array function takes a table. */
const CALLS: Call[] = [
  (t, random) => `VSTACK(${pick(random, TABLES)},${t})`,
  (t, random) => `VSTACK(${t},${pick(random, TABLES)},${pick(random, TABLES)})`,
  (t, random) => `HSTACK(${pick(random, TABLES)},${t})`,
  (t, random) => `SORT(${t},${pick(random, ["1", "1,-1", ",,TRUE"])})`,
  (t, random) => `SORTBY(${t},${pick(random, ["1", "{1}"])})`,
  (t, random) => `INDEX(${t},${pick(random, ["1", "1,1", "0"])})`,
  (t, random) => `TOCOL(${t},${pick(random, ["0", "1", "3"])})`,
  (t, random) => `TOROW(${t},${pick(random, ["0", "1"])})`,
  (t, random) => `WRAPROWS(${t},${pick(random, ["1", "2"])})`,
  (t, random) => `WRAPCOLS(${t},${pick(random, ["1", "2"])})`,
  (t, random) => `TAKE(${t},${pick(random, ["1", "-1"])})`,
  (t, random) => `DROP(${t},${pick(random, ["0", "-1"])})`,
  (t, random) => `EXPAND(${t},${pick(random, ["2", "2,2"])})`,
  (t, random) => `CHOOSEROWS(${t},${pick(random, ["1", "-1"])})`,
  (t) => `CHOOSECOLS(${t},1)`,
  (t, random) => `UNIQUE(${t},${pick(random, ["TRUE", "FALSE"])})`,
  (t, random) => `FILTER(${t},${pick(random, ["TRUE", "FALSE", "{TRUE}"])})`,
  (t) => `ARRAY_CONSTRAIN(${t},1,1)`,
];

/** A formula reading a call whose table place is `table`. */
function formulaWith(table: string, call: Call, reader: string, suffix: string, random: Random): string {
  const written = call(table, random);
  return reader === "" ? `=${written}${suffix}` : `=${reader}${written})`;
}

describe(`generated empty table places (seed ${SEED})`, () => {
  it("answer as the same call reading a name LET bound empty", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [call, reader, suffix, drawSeed] = [pick(random, CALLS), pick(random, READERS), pick(random, SUFFIXES), Math.floor(random() * DEFAULT_SEED)];
      const empty = formulaWith("", call, reader, suffix, seededRandom(drawSeed));
      const bound = `=LET(e,,${formulaWith("e", call, reader, suffix, seededRandom(drawSeed)).slice(1)})`;
      assert.deepEqual(spilledBeside(empty, [[0]]), spilledBeside(bound, [[0]]), `seed ${SEED}: ${empty} against ${bound}`);
    });
  });
});
