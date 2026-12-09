// A formula that may spill, calculated early for a read below it, reading a cell still being
// calculated (#499). Rerun the generated check with SPILL_PROBE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { blockingCells, newProbeJournal, tableReachesArea } from "../../src/engine/spillProbe.ts";
import type { CalculatedSheet, CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const calculatedColumn = (column: readonly (string | number)[]): CalculatedSheet =>
  new SpreadsheetEngine().calculate({ name: "S", data: column.map((v) => [{ v }]) });

const answers = (column: readonly (string | number)[]): CellValue[] => calculatedColumn(column).data.map((row) => row[0] ?? "");

describe("a table calculated before a cell it reads has its answer", () => {
  it("answers as the cell read directly, the reported sheet verbatim", () => {
    const sheet = calculatedColumn(["=A2", "=A4", "=INDEX(A1,1)", 4]);
    assert.deepEqual(
      sheet.data.map((row) => row[0]),
      [4, 4, 4, 4],
    );
    assert.deepEqual(sheet.errors, []);
  });

  it("through OFFSET, LET, INDIRECT and XLOOKUP", () => {
    ["=OFFSET(A1,0,0)", "=LET(q,A1,q)", '=INDIRECT("A1")', "=XLOOKUP(4,A1:A2,A1:A2)"].forEach((formula) =>
      assert.deepEqual(answers(["=A2", "=A4", formula, 4]), [4, 4, 4, 4], formula),
    );
  });

  it("in a longer chain, and in a table that spills elsewhere", () => {
    assert.deepEqual(answers(["=A2+1", "=A5+1", "=LET(q,A1,q*10)", "=A1", 5]), [7, 6, 70, 7, 5]);
    assert.deepEqual(answers(["=A2", "=A5", "=SEQUENCE(A1+2)", "", ""]), [0, 0, 1, 2, ""]);
  });
});

describe("a loop through a table", () => {
  it("a cell reading where a table spills, the table reading that cell, is a loop", () => {
    const sheet = calculatedColumn(["=A2", "=A4", "=SEQUENCE(A1+2)", ""]);
    assert.deepEqual(sheet.data.map((row) => row[0]).slice(0, 3), ["#REF!", "#REF!", "#REF!"]);
    assert.ok(sheet.errors.every((error) => error.type === "circular"));
  });

  it("a range read the same way", () => {
    assert.deepEqual(answers(["=A2", "=SUM(A4:A6)", "=SEQUENCE(A1+2)", "", "", ""]).slice(0, 3), ["#REF!", "#REF!", "#REF!"]);
  });

  it("a table that is itself on a loop does not put its readers on one", () => {
    assert.deepEqual(answers(["=9", "=SUM(A5,2)", "=FILTER(A1:A3,A1:A3>0,0)", "", '=INDIRECT("A4")']), [9, 2, "#REF!", "", 0]);
  });
});

describe("spillProbe", () => {
  it("blockingCells: the loop reads of cells calculating before the probe, and nothing else", () => {
    assert.deepEqual(blockingCells(["a", "b", "c"], new Set(["b", "x"])), ["b"]);
    assert.deepEqual(blockingCells([], new Set(["b"])), []);
    assert.deepEqual(blockingCells(["a"], new Set()), []);
  });

  it("tableReachesArea: a cell inside the area, edges included, and none outside", () => {
    const area = { top: 2, left: 1, bottom: 4, right: 3 };
    assert.equal(tableReachesArea([{ row: 2, col: 1 }], area), true);
    assert.equal(tableReachesArea([{ row: 4, col: 3 }], area), true);
    assert.equal(
      tableReachesArea(
        [
          { row: 1, col: 1 },
          { row: 5, col: 3 },
          { row: 3, col: 0 },
          { row: 3, col: 4 },
        ],
        area,
      ),
      false,
    );
    assert.equal(tableReachesArea([], area), false);
  });

  it("the journal undoes a probe's steps last first, keeps a kept one's, and notes nothing outside a probe", () => {
    const journal = newProbeJournal();
    const log: string[] = [];
    journal.note(() => log.push("outside"));
    const outer = journal.open();
    journal.note(() => log.push("first"));
    journal.open();
    journal.note(() => log.push("inner"));
    journal.keep();
    journal.note(() => log.push("last"));
    assert.equal(journal.isOpen(), true);
    journal.undo(outer);
    assert.deepEqual(log, ["last", "inner", "first"]);
    assert.equal(journal.isOpen(), false);
  });
});

const baseSeed = Number(process.env["SPILL_PROBE_SEED"] ?? Date.now() % 1_000_000);
const ROWS = 6;

/** One formula of a generated column, reading another cell of it through a call that may spill. */
const generatedCell = (random: Random): string => {
  const ref = (): string => `A${1 + Math.floor(random() * ROWS)}`;
  return pick(random, [
    () => `=${ref()}+1`,
    () => `=SUM(${ref()},2)`,
    () => `=INDEX(A1:A${ROWS},${1 + Math.floor(random() * ROWS)})`,
    () => `=LET(q,${ref()},q*2)`,
    () => `=OFFSET(${ref()},0,0)`,
    () => `=IF(TRUE,${ref()})`,
    () => `=XLOOKUP(${ref()},A1:A${ROWS},A1:A${ROWS},0)`,
    () => `=INDIRECT("${ref()}")`,
    () => `=SUM(A1:${ref()})`,
    () => `=${1 + Math.floor(random() * 9)}`,
    () => "",
  ])();
};

/** Each formula answers what it answers with every other cell written as its answer. */
const answersAgree = (column: readonly string[]): boolean => {
  const got = answers(column);
  if (got.includes("#REF!")) return true;
  return column.every((formula, index) => {
    if (!formula.startsWith("=")) return true;
    const fixed = column.map((other, at) => (at === index || !other.startsWith("=") ? other : String(got[at] ?? "")));
    return answers(fixed)[index] === got[index];
  });
};

describe(`generated columns without a loop (seed ${baseSeed})`, () => {
  it("each formula agrees with the answers of the cells it reads", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const column = Array.from({ length: ROWS }, () => generatedCell(random));
      assert.ok(answersAgree(column), `seed ${baseSeed}: ${JSON.stringify(column)}`);
    });
  });
});
