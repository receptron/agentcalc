// A call lifted over a one-cell array or range answers its element as the same call lifted over a wider one answers
// its first element: the same value, the same draws. Rerun with ONE_ELEMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const FIXED_SEED = 979;
const SEED = Number(process.env["ONE_ELEMENT_SEED"] ?? Date.now() % 100000);
const TRIALS = 300;
const LET_SHARE = 0.5;
const DRAWN_RANGE_SHARE = 0.1;
const DRAWS = [0.3, 0.7, 0.1, 0.9, 0.5, 0.2, 0.8, 0.6];

// What the element's one value is, written in an array constant or held in the cell a range reads.
const PLAIN_VALUES = ["1", "0", "2", "3", "-1", "0.5", '"a"', '""', "TRUE", "FALSE"];
const VALUES = [...PLAIN_VALUES, "#N/A", "#DIV/0!"];
const ARGUMENTS = ["A1", "A2", "B1", "B3", "A4", "1", "0", '"x"', "2"];
// One-value calls over the lifted operand `$`, `@` an argument: plain, choosing, catching, answering a table, lifting again, reading a draw.
const CALLS = [
  "ROUND($,@)",
  "ABS($)",
  "IF($,@,@)",
  "LEN($)",
  'TEXT($,"0.0")',
  "INDEX(A1:A3,$)",
  "MATCH($,{1;2;3},0)",
  'VLOOKUP($,{1,"p";2,"q"},2,FALSE)',
  "IFERROR($,@)",
  "IFNA($,@)",
  "CHOOSE($,@,B3)",
  'MID("abcd",$,1)',
  "ERROR.TYPE($)",
  "MOD(@,$)",
  "IF($,B3,@)",
  "XLOOKUP($,A1:A3,B1:B3)",
  'XLOOKUP($,A1:A3,B1:B3)&""',
  'INDEX(B1:B3,$)&""',
  "SEQUENCE($)",
  "SEQUENCE($,1,@)",
  "ISBLANK(INDEX(B1:B3,LOG10($)))",
  "ABS(INDEX(A1:A3,SIGN($)))",
  "IF(RAND()<0.5,$,@)",
];
// Criteria beside a range that draws, an error among them left out: such a criterion already answers apart by width.
const DRAWN_RANGE_CALLS = ["COUNTIF(IF(RAND()<0.4,1/0,1),$)", "SUMIF(IF(RAND()<0.2,NA(),1),$)"];

/** A formula, and how many cells under it must stay as the wider form leaves them. */
interface Form {
  formula: string;
  below: number;
}

interface Answer {
  column: (CellValue | undefined)[];
  errors: string[];
  draws: number;
}

/** What C1 and the `below` cells under it hold, the errors C1 reports, and the draws taken, on a sheet whose A1:A4 hold
 *  1, 2, 3 and #DIV/0!, B1 "t", and A5:B5 the two values. */
function answerOf({ formula, below }: Form, [first, second]: readonly [string, string]): Answer {
  const held = (value: string): string => (value.startsWith("#") || value.startsWith('"') ? `=${value}` : value);
  const rows = [[1, "t", formula], [2], [3], ["=1/0"], [held(first), held(second)]];
  const data = rows.map((row) => row.map((v) => ({ v })));
  const { answer: sheet, draws } = withScriptedDraws(DRAWS, () => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]);
  const reported = (sheet?.errors ?? []).filter(({ cell }) => cell.row === 0 && cell.col === 2);
  const column = Array.from({ length: below + 1 }, (_, row) => sheet?.data[row]?.[2]);
  return { column, errors: reported.map(({ error }) => error), draws };
}

/** One call written over a one-cell operand and over a wider one: an array constant LET binds, or a range. Directly over
 *  a one-cell range, a nested call's whole answer still spills, so only C1 is compared there. */
function forms(random: Random): { one: Form; wide: Form; values: [string, string] } {
  const drawnRange = random() < DRAWN_RANGE_SHARE;
  const call = pick(random, drawnRange ? DRAWN_RANGE_CALLS : CALLS).replace(/@/g, () => pick(random, ARGUMENTS));
  const values: [string, string] = [pick(random, drawnRange ? PLAIN_VALUES : VALUES), pick(random, VALUES)];
  const over = (operand: string): string => call.replaceAll("$", operand);
  if (random() >= LET_SHARE) return { one: { formula: `=${over("A5:A5")}`, below: 0 }, wide: { formula: `=${over("A5:B5")}`, below: 0 }, values };
  const bound = (array: string): Form => ({ formula: `=LET(x,{${array}},${over("x")})`, below: 1 });
  return { one: bound(values[0]), wide: bound(values.join(",")), values };
}

function checkSeed(seed: number): void {
  const random = seededRandom(seed);
  Array.from({ length: TRIALS }).forEach(() => {
    const { one, wide, values } = forms(random);
    const note = `${one.formula} against ${wide.formula}, values ${values.join(" ")} (ONE_ELEMENT_SEED=${seed})`;
    assert.deepEqual(answerOf(one, values), answerOf(wide, values), note);
  });
}

describe("a call lifted over one cell", () => {
  it("answers its element as a lift over a wider array answers its first, with the same draws", () => checkSeed(FIXED_SEED));

  it(`does so over a seed of its own (ONE_ELEMENT_SEED=${SEED})`, () => checkSeed(SEED));
});
