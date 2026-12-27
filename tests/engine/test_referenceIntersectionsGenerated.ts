// Generated checks for the intersection operator: a chain of written references joined by spaces answers what
// the cells all of them cover answer, counted cell by cell here (#NULL! for none, #REF! for two sheets), in brackets
// that only group or not, and spaces placed only beside operators, separators and brackets leave a formula as written. Rerun with
// INTERSECTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook } from "../../src/engine/index.ts";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { withIntersectionsWritten } from "../../src/engine/referenceIntersections.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expression } from "./formulaGenerator.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["INTERSECTION_SEED"] ?? Date.now() % 100000);
const CHAIN_COUNT = 300;
const FORMULA_COUNT = 400;
const GRID = 6;
const MAX_CHAIN = 3;
const GROUPED_CHAIN = 5;
const RUN_GROUP_SHARE = 0.7;
const MAX_SPACES = 3;
const MAX_BRACKETS = 3;
const SPACE_SHARE = 0.4;
const ROW_WEIGHT = 100;
const seedNote = (formula: string): string => `${formula} (INTERSECTION_SEED=${SEED})`;

interface Area {
  text: string;
  sheet: string;
  cells: Set<string>;
}

const index = (random: Random): number => Math.floor(random() * GRID);
function span(random: Random): [number, number] {
  const [first, second] = [index(random), index(random)];
  return [Math.min(first, second), Math.max(first, second)];
}
const cellKey = (row: number, col: number): string => `${row},${col}`;

/** Every cell of the grid in rows `rows` and columns `cols`, both 0-based and inclusive. */
function cellsIn([top, bottom]: [number, number], [left, right]: [number, number]): Set<string> {
  const rows = Array.from({ length: bottom - top + 1 }, (_, offset) => top + offset);
  return new Set(rows.flatMap((row) => Array.from({ length: right - left + 1 }, (_, offset) => cellKey(row, left + offset))));
}

const WHOLE: [number, number] = [0, GRID - 1];

/** A written area on the grid: a cell, a range, whole columns or whole rows, perhaps naming a sheet. */
function area(random: Random): Area {
  const [rows, cols] = [span(random), span(random)];
  const sheet = pick(random, ["", "", "", "Sheet1!", "Sheet2!"]);
  const cellText = (row: number, col: number): string => `${pick(random, ["", "$"])}${indexToColumn(col)}${row + 1}`;
  const shapes: (() => Omit<Area, "sheet">)[] = [
    () => ({ text: cellText(rows[0], cols[0]), cells: cellsIn([rows[0], rows[0]], [cols[0], cols[0]]) }),
    () => ({ text: `${cellText(rows[1], cols[1])}:${cellText(rows[0], cols[0])}`, cells: cellsIn(rows, cols) }),
    () => ({ text: `${indexToColumn(cols[0])}:${indexToColumn(cols[1])}`, cells: cellsIn(WHOLE, cols) }),
    () => ({ text: `${rows[0] + 1}:${rows[1] + 1}`, cells: cellsIn(rows, WHOLE) }),
  ];
  const shape = pick(random, shapes)();
  return { text: `${sheet}${shape.text}`, sheet: sheet === "Sheet2!" ? "Sheet2" : "Sheet1", cells: shape.cells };
}

const spaces = (random: Random): string => " ".repeat(1 + Math.floor(random() * MAX_SPACES));
const valueAt = (key: string): number =>
  key
    .split(",")
    .map(Number)
    .reduce((row, col) => (row + 1) * ROW_WEIGHT + col);

/** Two areas' shared cells, left to right: #REF! for two sheets, #NULL! for no cell. */
const sharedCells = (sofar: Area | string, next: Area): Area | string => {
  if (typeof sofar === "string") return sofar;
  if (sofar.sheet !== next.sheet) return "#REF!";
  const cells = new Set([...sofar.cells].filter((key) => next.cells.has(key)));
  return cells.size === 0 ? "#NULL!" : { ...sofar, cells };
};

/** What `SUM` of the chain answers, counted cell by cell over the grid; the grid's cells hold every value there is. */
function expectedSum([head, ...rest]: readonly Area[]): CellValue {
  const shared = head === undefined ? "#NULL!" : rest.reduce(sharedCells, head);
  if (typeof shared === "string") return shared;
  const weight = shared.sheet === "Sheet2" ? 2 : 1;
  return [...shared.cells].reduce((sum, key) => sum + valueAt(key) * weight, 0);
}

const grid = (weight: number): number[][] =>
  Array.from({ length: GRID }, (_, row) => Array.from({ length: GRID }, (_cell, col) => valueAt(cellKey(row, col)) * weight));

// Below the grid and right of it, so no whole row or column a formula reads holds a formula.
const FORMULA_COLUMN = GRID + 1;

function answers(formulas: readonly string[]): CellValue[] {
  const formulaRows = formulas.map((v) => [...Array.from({ length: FORMULA_COLUMN }, () => ""), { v }]);
  const [sheet] = calculateWorkbook([
    { name: "Sheet1", data: [...grid(1), ...formulaRows] },
    { name: "Sheet2", data: grid(2) },
  ]);
  return formulas.map((_, row) => sheet?.data[GRID + row]?.[FORMULA_COLUMN] ?? null);
}

/** `text` in up to `MAX_BRACKETS` pairs of brackets that only group, perhaps with spaces inside them. */
function grouped(text: string, random: Random): string {
  const depth = Math.floor(random() * (MAX_BRACKETS + 1));
  const inside = (): string => (random() < SPACE_SHARE ? spaces(random) : "");
  return Array.from({ length: depth }).reduce<string>((sofar) => `(${inside()}${sofar}${inside()})`, text);
}

/** `chain` with every area on the formula's own sheet, so grouping cannot change which of #REF! and #NULL! comes first. */
const onOneSheet = (chain: readonly Area[]): Area[] => chain.map((each) => ({ ...each, sheet: "Sheet1", text: each.text.replace(SHEET_PREFIX, "") }));
const SHEET_PREFIX = /^Sheet\d!/;

/** The chain written with consecutive runs of it in brackets that only group, each run perhaps grouped again. */
function groupedRuns(chain: readonly Area[], random: Random): string {
  if (chain.length === 1) return grouped(chain[0]?.text ?? "", random);
  const cut = 1 + Math.floor(random() * (chain.length - 1));
  const run = (part: readonly Area[]): string => (part.length > 1 && random() < RUN_GROUP_SHARE ? `(${groupedRuns(part, random)})` : groupedRuns(part, random));
  return `${run(chain.slice(0, cut))}${spaces(random)}${run(chain.slice(cut))}`;
}

// Spaces Excel reads as no operator: beside an operator, a separator or a bracket.
const SPACEABLE = new Set("+-*/^&=<>(),;{}");

/** `body` with spaces put only beside the punctuation that `SPACEABLE` lists. */
function spacedBesidePunctuation(body: string, random: Random): string {
  const tokens = formulaTokens(body);
  const beside = (at: number): boolean => SPACEABLE.has(tokens[at]?.text ?? "") || SPACEABLE.has(tokens[at - 1]?.text ?? "");
  return tokens.map((token, at) => (at > 0 && beside(at) && random() < SPACE_SHARE ? spaces(random) : "") + token.text).join("");
}

describe(`the intersection operator over generated references (seed ${SEED})`, () => {
  const random = seededRandom(SEED);

  it("answers the cells every reference of the chain covers", () => {
    const chains = Array.from({ length: CHAIN_COUNT }, () => Array.from({ length: 2 + Math.floor(random() * (MAX_CHAIN - 1)) }, () => area(random)));
    const formulas = chains.map((chain) => `=SUM(${chain.map((each) => each.text).reduce((sofar, text) => `${sofar}${spaces(random)}${text}`)})`);
    const calculated = answers(formulas);
    chains.forEach((chain, at) => assert.equal(calculated[at], expectedSum(chain), seedNote(formulas[at] ?? "")));
  });

  it("answers the same with each reference of the chain in brackets that only group", () => {
    const chains = Array.from({ length: CHAIN_COUNT }, () => Array.from({ length: 2 + Math.floor(random() * (MAX_CHAIN - 1)) }, () => area(random)));
    const formulas = chains.map(
      (chain) => `=SUM(${chain.map((each) => grouped(each.text, random)).reduce((sofar, text) => `${sofar}${spaces(random)}${text}`)})`,
    );
    const calculated = answers(formulas);
    chains.forEach((chain, at) => assert.equal(calculated[at], expectedSum(chain), seedNote(formulas[at] ?? "")));
  });

  it("answers the same with runs of the chain grouped in brackets, nested or not", () => {
    const chains = Array.from({ length: CHAIN_COUNT }, () =>
      onOneSheet(Array.from({ length: 2 + Math.floor(random() * (GROUPED_CHAIN - 1)) }, () => area(random))),
    );
    const formulas = chains.map((chain) => `=SUM(${groupedRuns(chain, random)})`);
    const calculated = answers(formulas);
    chains.forEach((chain, at) => assert.equal(calculated[at], expectedSum(chain), seedNote(formulas[at] ?? "")));
  });

  it("leaves a formula as written where spaces stand only beside operators, separators and brackets", () => {
    Array.from({ length: FORMULA_COUNT }, () => spacedBesidePunctuation(expression(random), random)).forEach((body) =>
      assert.equal(withIntersectionsWritten(body, "Sheet1"), body, seedNote(body)),
    );
  });
});
