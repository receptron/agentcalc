// Brackets that change nothing change no answer: a workbook answers alike with and without them, loops, spills,
// missing sheets and iteration included. Rerun a generated case with REDUNDANT_BRACKETS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { DIV_ZERO_ERROR, NA_ERROR, REF_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["REDUNDANT_BRACKETS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const ROWS = 4;
const COLUMNS = 4;

type Cells = Record<string, string | number>;

const sheetOf = (cells: Cells, iterativeCalculation?: unknown): SheetData => ({
  name: "Sheet1",
  data: Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLUMNS }, (_, col) => ({ v: cells[`${String.fromCharCode(65 + col)}${row + 1}`] ?? "" })),
  ),
  ...(iterativeCalculation === undefined ? {} : { iterativeCalculation }),
});

const gridOf = (cells: Cells, iterativeCalculation?: unknown): unknown[][] => {
  const sheet = sheetOf(cells, iterativeCalculation);
  return calculateSheet(sheet, [sheet], { skipFormatting: true }).data;
};

const answerAt = (cells: Cells, address: string, iterativeCalculation?: unknown): unknown =>
  gridOf(cells, iterativeCalculation)[Number(address.slice(1)) - 1]?.[address.charCodeAt(0) - 65];

/** The sheet with a formula in A1, written with its redundant brackets and without them (by default, those of `(1/0)`). */
const bothSpellings = (cells: Cells, bracketed: string, bare = bracketed.replace("(1/0)", "1/0")): [unknown[][], unknown[][]] => [
  gridOf({ ...cells, A1: bracketed }),
  gridOf({ ...cells, A1: bare }),
];

describe("redundant brackets around a failing group", () => {
  it("answers a circular reference the same with and without the brackets", () => {
    ["=(1/0)-B2", "=1/0-B2", "=(1/0)-A2:B3", "=1/0-A2:B3"].forEach((formula) => assert.deepEqual(answerAt({ B2: formula }, "B2"), REF_ERROR, formula));
  });

  it("finds a loop through another cell", () => {
    assert.deepEqual(answerAt({ A1: "=(1/0)-B1", B1: "=A1" }, "A1"), REF_ERROR);
    assert.deepEqual(answerAt({ A1: "=(1/0)-B1", B1: "=A1" }, "B1"), REF_ERROR);
    assert.deepEqual(answerAt({ A2: "=(1/0)-B1:B3", B2: "=A2" }, "A2"), REF_ERROR);
  });

  it("keeps the group's own error when nothing loops", () => {
    assert.deepEqual(answerAt({ B2: "=(1/0)-C2", C2: 5 }, "B2"), DIV_ZERO_ERROR);
    assert.deepEqual(answerAt({ B2: "=(1/0)-C2", C2: "=NA()" }, "B2"), DIV_ZERO_ERROR);
  });

  it("keeps an error left of the group ahead of the group's own", () => {
    assert.deepEqual(answerAt({ A1: "=B1+(1/0)", B1: "=NA()" }, "A1"), NA_ERROR);
  });

  it("keeps a pair whose comparison follows a line break", () => {
    assert.equal(answerAt({ A2: "=1+(1\n=2*3)" }, "A2"), 1);
  });

  it("keeps a pair after a number's exponent, and every pair beside an unresolved column reference", () => {
    assert.equal(answerAt({ A2: "=1E-(3*4)" }, "A2"), 1e-12);
    assert.equal(answerAt({ A2: "=1E+(2^3)" }, "A2"), 100_000_000);
    assert.equal(answerAt({ B1: 3, A2: "=1E-(B1*4)" }, "A2"), 1e-12);
    assert.equal(answerAt({ B1: 3, A2: "=1E+(B1^2)" }, "A2"), 1_000_000_000);
    assert.equal(answerAt({ A2: "=1E-((1+2)*4)" }, "A2"), 1e-12);
    assert.equal(answerAt({ A2: `=IF(TRUE,42,(T[1${">".repeat(20_000)}2]+1)+1)` }, "A2"), 42);
  });

  it("leaves a long grouped chain grouped, so it still answers", () => {
    const run = Array.from({ length: 50 }, () => "1").join("^");
    const grouped = Array.from({ length: 49 }).reduce<string>((chain) => `(${chain})^${run}`, run);
    assert.equal(answerAt({ A2: `=${grouped}` }, "A2"), 1);
  });

  it("settles competing spills alike", () => {
    const spills = { C1: "=SEQUENCE(2)", A2: "=SEQUENCE(1,3)" };
    ["=IFERROR((1/0)+A2+C1,C2)", "=IFERROR((1/0)+C1+A2,C2)", "=IFERROR((1/0)+A2,C2)", "=IFERROR((1/0)=C2=A2,C2)"].forEach((formula) => {
      const [bracketed, bare] = bothSpellings(spills, formula);
      assert.deepEqual(bracketed, bare, formula);
    });
    const [bracketed, bare] = bothSpellings(spills, "=IFERROR((Absent!A1=A2),C2)", "=IFERROR(Absent!A1=A2,C2)");
    assert.deepEqual(bracketed, bare);
    // The caught missing sheet's cell reads as a cell holding its #REF! (#870), so the comparison reads A2's spill too.
    assert.equal(bracketed[0]?.[0], 3);
  });

  it("finds a loop past a reference answering an error", () => {
    const [bracketed, bare] = bothSpellings({ B1: "=IFERROR(A1,7)", C1: "=NA()" }, "=(1/0)+B1+C1");
    assert.deepEqual(bracketed[0]?.[1], REF_ERROR);
    assert.deepEqual(bare[0]?.[1], REF_ERROR);
  });

  it("iterates one pass alike", () => {
    const cells = { B1: "=C1", C1: "=IFERROR(A1,7)" };
    const once = { enabled: true, maxIterations: 1 };
    const [bracketed, bare] = [gridOf({ ...cells, A1: "=(1/0)+B1" }, once), gridOf({ ...cells, A1: "=1/0+B1" }, once)];
    assert.deepEqual(bracketed, bare);
    assert.notDeepEqual(bracketed[0]?.[1], 7);
  });

  it("iterates the loop it finds as the unbracketed formula does", () => {
    ["=(1/0)-B2", "=1/0-B2"].forEach((formula) => assert.deepEqual(answerAt({ B2: formula }, "B2", { enabled: true }), DIV_ZERO_ERROR, formula));
  });
});

describe("redundant brackets beside a missing sheet", () => {
  it("finds the same loops", () => {
    [
      ["=(1/0)+B1+Absent!B1", 7],
      ["=(1/0)+Absent!B1+B1", REF_ERROR],
      ["=(1/0)=Absent!A1=B1", 7],
      ["=(1/0)+B1+(Absent!A1*2)", 7, "=1/0+B1+Absent!A1*2"],
      ["=(Absent!A1=B1+1)", 7, "=Absent!A1=B1+1"],
      ["=(Absent!A1=B1)=1", 7, "=Absent!A1=B1=1"],
      ["=IFERROR((Absent!A1*2)=B1,1)", REF_ERROR, "=IFERROR(Absent!A1*2=B1,1)"],
    ].forEach(([formula, b1, bareFormula]) => {
      const [bracketed, bare] = bothSpellings({ B1: "=IFERROR(A1,7)" }, String(formula), bareFormula === undefined ? undefined : String(bareFormula));
      assert.deepEqual(bracketed, bare, String(formula));
      assert.deepEqual(bracketed[0]?.[1], b1, String(formula));
    });
  });

  it("finds the loop past a missing sheet's cell IFERROR catches, which reads as a cell holding its #REF! (#870)", () => {
    ["=IFERROR(((Absent!A1=2))=A1,7)", "=IFERROR(((Absent!A1=2)=3)=A1,7)", "=IFERROR(Absent!A1=2=3=A1,7)"].forEach((formula) =>
      assert.deepEqual(answerAt({ A1: formula }, "A1"), REF_ERROR, formula),
    );
  });

  it("finds a loop behind a missing sheet inside a comparison side", () => {
    ["=IFERROR((Absent!A1*2)=A1,7)", "=IFERROR(Absent!A1*2=A1,7)"].forEach((formula) => assert.deepEqual(answerAt({ A1: formula }, "A1"), REF_ERROR, formula));
  });
});

/** A failing lead and how loosely it binds: its brackets are redundant before an operator binding no more tightly. */
const FAILING_LEADS: readonly [string, number][] = [
  ["1/0", 3],
  ["NA()", 5],
  ["SQRT(-1)", 5],
  ['"x"+1', 2],
  ["1/0+C1", 2],
];
const OPERATORS: readonly [string, number][] = [
  ["-", 2],
  ["+", 2],
  ["*", 3],
  ["/", 3],
  ["^", 4],
  ["&", 1],
  ["=", 0],
  ["<", 0],
];
const TAILS = ["B2", "A1:B3", "C1", "D4", "C1:D2", "2"];
const NEIGHBOURS: Cells = { C1: 3, D4: "=B2", C2: "=NA()", D2: "x" };

describe("generated: redundant brackets around a failing lead", () => {
  it(`answer as the bare formula (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const [lead, binding] = pick(random, FAILING_LEADS);
      const [operator] = pick(
        random,
        OPERATORS.filter(([, operatorBinding]) => operatorBinding <= binding),
      );
      const tail = pick(random, TAILS);
      const bare = `=${lead}${operator}${tail}`;
      const bracketed = `=(${lead})${operator}${tail}`;
      const label = `${bracketed} vs ${bare} (seed ${SEED})`;
      assert.deepEqual(answerAt({ ...NEIGHBOURS, B2: bracketed }, "B2"), answerAt({ ...NEIGHBOURS, B2: bare }, "B2"), label);
    });
  });
});
