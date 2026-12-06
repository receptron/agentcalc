// INDIRECT's R1C1 relative parts past the grid's edge wrap round to the other side (#718), as the
// answers Excel saved in IronCalc's `calc_tests/LOOKUP_AND_REFERENCE/INDIRECT.xlsx`, sheet
// `WrapAroud`, show; an offset as long as the axis is #REF!. OFFSET past the edge stays #REF!.
// Rerun the generated check with INDIRECT_WRAP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { wrappedR1C1Index } from "../../src/engine/r1c1Offset.ts";
import { indirectBounds, indirectWholeText, offsetBounds } from "../../src/engine/referenceArithmetic.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { SpreadsheetEngine, errorCodeOf } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

type Written = string | number;

// The `WrapAroud` sheet as Excel saved it: its value cells, then each formula with the answer Excel cached.
const VALUES: Record<string, Written> = { B1: 2, D1: 1000, D2: 2, XFD2: 7, F1048575: 41, D1048576: 2, F1048576: 42 };
const RECORDED: [string, string, Written][] = [
  ["E2", '=INDIRECT("RC[-5]", FALSE)', 7],
  ["H3", '=SUM(INDIRECT("R[-4]", FALSE))', 41],
  ["H5", '=SUM(INDIRECT("R[-5]C[-4]:R[-3]C[-4]", FALSE))', 4],
  ["F6", '=INDIRECT("R[-6]C", FALSE)', 42],
  ["G6", '=INDIRECT("R[-7]C[-1]", FALSE)', 41],
  ["H7", '=INDIRECT("R[-1048576]C", FALSE)', "#REF!"],
  ["H8", '=INDIRECT("RC[16384]", FALSE)', "#REF!"],
  ["J12", '=INDIRECT("R[-2147483648]C", FALSE)', "#REF!"],
  ["A1048576", '=INDIRECT("R[1]C[1]", FALSE)', 2],
];

const ADDRESS = /^([A-Z]+)(\d+)$/;
const position = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1 };
};

/** The sheet as jagged rows: a row holds cells only up to its last written one, so XFD2 and row 1048576 stay cheap. */
function sparseSheet(cells: [string, Written][]): { v: Written }[][] {
  const data: { v: Written }[][] = Array.from({ length: EXCEL_ROWS }, () => []);
  cells.forEach(([address, value]) => {
    const { row, col } = position(address);
    const cellsInRow = data[row] ?? [];
    while (cellsInRow.length <= col) cellsInRow.push({ v: "" });
    cellsInRow[col] = { v: value };
  });
  return data;
}

const shown = (value: CellValue | undefined): CellValue | undefined => errorCodeOf(value) ?? value;

describe("INDIRECT R1C1 wraparound: Excel's recorded answers", () => {
  const cells: [string, Written][] = [...Object.entries(VALUES), ...RECORDED.map(([cell, formula]): [string, Written] => [cell, formula])];
  const calculated = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data: sparseSheet(cells) }])[0]?.data ?? [];
  RECORDED.forEach(([cell, formula, expected]) => {
    it(`${cell} ${formula} → ${expected}`, () => {
      const { row, col } = position(cell);
      assert.equal(shown(calculated[row]?.[col]), expected);
    });
  });
});

describe("wrappedR1C1Index", () => {
  it("lands inside the axis without wrapping", () => {
    assert.equal(wrappedR1C1Index(5, -2, EXCEL_ROWS), 3);
    assert.equal(wrappedR1C1Index(0, 0, EXCEL_COLUMNS), 0);
  });
  it("wraps past either end", () => {
    assert.equal(wrappedR1C1Index(0, -1, EXCEL_ROWS), EXCEL_ROWS - 1);
    assert.equal(wrappedR1C1Index(EXCEL_ROWS - 1, 1, EXCEL_ROWS), 0);
    assert.equal(wrappedR1C1Index(1, -(EXCEL_COLUMNS - 1), EXCEL_COLUMNS), 2);
    assert.equal(wrappedR1C1Index(EXCEL_COLUMNS - 1, EXCEL_COLUMNS - 1, EXCEL_COLUMNS), EXCEL_COLUMNS - 2);
  });
  it("refuses an offset as long as the axis or longer", () => {
    [EXCEL_ROWS, -EXCEL_ROWS, EXCEL_ROWS + 1, -2147483648, Number.MAX_SAFE_INTEGER].forEach((offset) =>
      assert.equal(wrappedR1C1Index(3, offset, EXCEL_ROWS), null, String(offset)),
    );
  });
  it("refuses a start off the axis or numbers that are not whole", () => {
    [
      [-1, 0],
      [EXCEL_COLUMNS, 0],
      [0.5, 1],
      [1, 0.5],
      [Number.NaN, 1],
      [1, Number.NaN],
      [1, Number.POSITIVE_INFINITY],
    ].forEach(([current = 0, offset = 0]) => assert.equal(wrappedR1C1Index(current, offset, EXCEL_COLUMNS), null, `${current} ${offset}`));
  });
});

describe("OFFSET and A1-style INDIRECT do not wrap", () => {
  it("OFFSET past the edge is #REF!", () => {
    const a1 = { sheetPrefix: "", startRow: 1, endRow: 1, startCol: 0, endCol: 0 };
    assert.equal(offsetBounds(a1, { rows: -1, cols: 0 }), null);
    assert.equal(offsetBounds(a1, { rows: 0, cols: -1 }), null);
  });
  it("A1 text past the edge is #REF!", () => {
    assert.equal(indirectBounds("XFE1", true, { row: 0, col: 0 }), null);
    assert.equal(indirectBounds("A1048577", true, { row: 0, col: 0 }), null);
  });
});

// Generated: R1C1 text (cells, ranges, whole rows and columns, absolute, relative, left out, perhaps
// on a named sheet) from origins at every edge. Property: with every relative offset shorter than its
// axis, the text names what it names with each offset replaced by the in-grid one reaching the same
// wrapped place; with any offset as long as its axis, it names nothing.
const SEED = Number(process.env.INDIRECT_WRAP_SEED ?? Date.now() % 1_000_000);
const CASES = 3000;
const AXIS = { R: EXCEL_ROWS, C: EXCEL_COLUMNS } as const;
type Kind = keyof typeof AXIS;
interface Origin {
  row: number;
  col: number;
}

const nearEdges = (length: number): number[] => [0, 1, 2, Math.floor(length / 2), length - 3, length - 2, length - 1];
const offsetsFrom = (random: Random, length: number, at: number): number[] => [
  0,
  1,
  -1,
  2,
  -2,
  length - 1,
  1 - length,
  length,
  -length,
  -at - 1,
  length - at,
  Math.floor(random() * 2 * length) - length,
];
const startOf = (kind: Kind, origin: Origin): number => (kind === "R" ? origin.row : origin.col);

function partText(random: Random, kind: Kind, origin: Origin): string {
  const mode = pick(random, ["relative", "relative", "absolute", "left out"]);
  if (mode === "left out") return kind;
  if (mode === "absolute") return `${kind}${pick(random, [1, 2, AXIS[kind]])}`;
  return `${kind}[${pick(random, offsetsFrom(random, AXIS[kind], startOf(kind, origin)))}]`;
}

const cellText = (random: Random, origin: Origin): string => partText(random, "R", origin) + partText(random, "C", origin);

function generatedText(random: Random, origin: Origin): string {
  const prefix = pick(random, ["", "Sheet2!", "'My sheet'!"]);
  const kind = pick(random, ["R", "C"] as const);
  const body = pick(random, [
    () => cellText(random, origin),
    () => `${cellText(random, origin)}:${cellText(random, origin)}`,
    () => partText(random, kind, origin),
    () => `${partText(random, kind, origin)}:${partText(random, kind, origin)}`,
  ])();
  return prefix + body;
}

const RELATIVE_PART = /([RC])\[(-?\d+)\]/g;
const isKind = (text: string | undefined): text is Kind => text === "R" || text === "C";

/** The text with every relative offset replaced by the in-grid one reaching the same wrapped place; null if one is too long. */
function inGridText(text: string, origin: Origin): string | null {
  const parts = [...text.matchAll(RELATIVE_PART)];
  const tooLong = parts.some(([, kind, offset]) => isKind(kind) && Math.abs(Number(offset)) >= AXIS[kind]);
  if (tooLong) return null;
  return text.replace(RELATIVE_PART, (written, kind: string, offset: string) => {
    if (!isKind(kind)) return written;
    const start = startOf(kind, origin);
    const length = AXIS[kind];
    return `${kind}[${((((start + Number(offset)) % length) + length) % length) - start}]`;
  });
}

describe(`INDIRECT R1C1 wraparound over generated text (INDIRECT_WRAP_SEED=${SEED})`, () => {
  it("names the in-grid equivalent, or nothing for an offset as long as its axis", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const origin = { row: pick(random, nearEdges(EXCEL_ROWS)), col: pick(random, nearEdges(EXCEL_COLUMNS)) };
      const text = generatedText(random, origin);
      const equivalent = inGridText(text, origin);
      const label = `${text} from row ${origin.row} col ${origin.col}`;
      if (equivalent === null) {
        assert.equal(indirectBounds(text, false, origin), null, label);
        assert.notEqual(typeof indirectWholeText(text, false, origin), "string", label);
        return;
      }
      assert.deepEqual(indirectBounds(text, false, origin), indirectBounds(equivalent, false, origin), label);
      assert.deepEqual(indirectWholeText(text, false, origin), indirectWholeText(equivalent, false, origin), label);
    });
  });
});
