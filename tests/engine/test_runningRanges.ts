// Running totals and counts over a range growing by one row per row (`SUM(B$1:B7)`), which reads each
// range once: their answers against pandas, a read or an index made only for a range asked again, and
// each generated reader answering as it does written alone. Rerun the generated part with
// RUNNING_RANGES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { builtOnSecondUse } from "../../src/engine/secondUseIndex.ts";
import { keptRangeReads, type RangeToRead } from "../../src/engine/keptRangeReads.ts";
import type { OpenSheet } from "../../src/engine/openSheetTypes.ts";
import { closeToPandas, describeReference, pandasReference } from "./pandasReference.ts";
import { runningRangeWorkbook, type RunningSheet } from "./runningRangeGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

interface RunningCase {
  keys: string[];
  amounts: number[];
  cumsum: number[];
  mean: number[];
  max: number[];
  count: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isRunningCase = (value: unknown): value is RunningCase =>
  isRecord(value) &&
  Array.isArray(value["keys"]) &&
  value["keys"].every((key) => typeof key === "string") &&
  ["amounts", "cumsum", "mean", "max", "count"].every((field) => isNumberList(value[field]));

const RUNNING_COLUMNS = (row: number): string[] => [`=SUM(B$1:B${row})`, `=AVERAGE(B$1:B${row})`, `=MAX(B$1:B${row})`, `=COUNTIF(A$1:A${row},A${row})`];

/** The running formulas of each row, calculated over the case's keys and amounts. */
function runningAnswers({ keys, amounts }: RunningCase): unknown[][] {
  const data = keys.map((key, index) => [key, amounts[index] ?? 0, ...RUNNING_COLUMNS(index + 1)]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).map((cells) => cells.slice(2).map((cell) => (isRecord(cell) && "v" in cell ? cell["v"] : cell)));
}

describeReference(
  "Running SUM, AVERAGE, MAX and COUNTIF against pandas",
  pandasReference("running-reference.json", isRunningCase),
  (each) => `${each.keys.length} rows`,
  (each) => {
    const answers = runningAnswers(each);
    each.cumsum.forEach((_total, row) => {
      const expected = [each.cumsum[row], each.mean[row], each.max[row], each.count[row]];
      expected.forEach((value, column) => {
        const actual = answers[row]?.[column];
        assert.ok(
          typeof actual === "number" && typeof value === "number" && closeToPandas(actual, value),
          `row ${row}, column ${column}: ${String(actual)} vs ${String(value)}`,
        );
      });
    });
  },
);

/** An index asked for through builtOnSecondUse, counting its builds; the scanning one is `{ built: 0 }`. */
const counted = () => {
  const builds = { count: 0 };
  const ask = builtOnSecondUse(() => ({ built: ++builds.count }), { built: 0 });
  return { builds, ask };
};

describe("builtOnSecondUse", () => {
  it("gives the scanning index at the first ask and builds nothing", () => {
    const { builds, ask } = counted();
    assert.deepEqual(ask(), { built: 0 });
    assert.equal(builds.count, 0);
  });
  it("builds once at the second ask and gives that index from then on", () => {
    const { builds, ask } = counted();
    const answers = [ask(), ask(), ask(), ask()];
    assert.equal(builds.count, 1);
    assert.equal(answers[1], answers[3]);
    assert.deepEqual(answers[1], { built: 1 });
  });
});

/** A sheet every read of which calculates nothing, its spilled-cell count given by `spilled`. */
function quietSheet(spilled: { count: number }): OpenSheet {
  return {
    calculated: [],
    read: () => 0,
    ensureSpillsReaching: () => undefined,
    spillsPendingReaching: () => false,
    spillsProbedReaching: () => false,
    readInPlaceOf: () => () => undefined,
    spillsMayReach: () => false,
    isCalculated: () => true,
    calculateAt: () => undefined,
    isSpilled: () => false,
    spilledCellCount: () => spilled.count,
    extent: () => ({ rows: 0, columns: 0 }),
    answeredArea: () => null,
    settleDeferredTables: () => false,
  };
}

/** A keeper over a quiet sheet, counting the reads it makes; each read answers its count. */
const countedKeeper = () => {
  const spilled = { count: 0 };
  const target: RangeToRead = { range: "B1:B9", sheet: quietSheet(spilled), corner: { row: 8, col: 1 } };
  const reads = { count: 0 };
  const keep = keptRangeReads({ readsAreTraced: () => false, undoneProbes: () => 0, formulaCellsOf: () => [] })<number[]>((values) => [...values]);
  const ask = (key: string) => keep(key, target, () => [++reads.count]);
  return { spilled, reads, ask };
};

describe("keptRangeReads", () => {
  it("reads a range asked once and keeps nothing of it", () => {
    const { reads, ask } = countedKeeper();
    ["B1:B1", "B1:B2", "B1:B3"].forEach(ask);
    assert.equal(reads.count, 3);
  });
  it("reads a range again at its second ask, keeps that read and reads no more", () => {
    const { reads, ask } = countedKeeper();
    const answers = ["B:B", "B:B", "B:B", "B:B"].map(ask);
    assert.equal(reads.count, 2);
    assert.deepEqual(answers, [[1], [2], [2], [2]]);
  });
  it("reads again once the stamp moves", () => {
    const { spilled, reads, ask } = countedKeeper();
    ["B:B", "B:B"].forEach(ask);
    spilled.count += 1;
    assert.deepEqual(ask("B:B"), [3]);
    assert.equal(reads.count, 3);
  });
});

const SEED = Number(process.env["RUNNING_RANGES_SEED"] ?? Date.now() % 100000);
const WORKBOOKS = 40;

const calculated = (sheets: RunningSheet[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets));
const readerAnswers = (sheets: RunningSheet[]) => calculated(sheets).find(({ name }) => name === "R")?.data ?? [];

/** The workbook with sheet R holding only the formula at `row`. */
const withReaderAlone = (sheets: RunningSheet[], row: number): RunningSheet[] =>
  sheets.map((sheet) => (sheet.name === "R" ? { name: "R", data: sheet.data.map((cells, r) => cells.map((cell) => (r === row ? cell : null))) } : sheet));

describe(`generated running ranges (seed ${SEED})`, () => {
  it("answer each reader among many reads of the same ranges as it answers written alone", () =>
    Array.from({ length: WORKBOOKS }, (_, offset) => SEED + offset).forEach((seed) => {
      const sheets = runningRangeWorkbook(seededRandom(seed));
      const answered = readerAnswers(sheets);
      (sheets.find(({ name }) => name === "R")?.data ?? []).forEach((cells, row) => {
        if (cells[0] === null) return;
        assert.deepEqual(answered[row]?.[0], readerAnswers(withReaderAlone(sheets, row))[row]?.[0], `seed ${seed}, R row ${row}: ${String(cells[0])}`);
      });
    }));
});
