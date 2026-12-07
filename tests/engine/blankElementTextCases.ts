// Generated sheets and formulas for reading blank array elements (blankElement.ts) as a blank cell is read.
// A producer is a call answering elements that stand for cells (`INDEX(A1:A5,{3;1})` stands for A3, A1) or
// for a blank (EXPAND's empty pad stands for the blank cell H1); each reader over the producer must answer
// as the same reader over the references the elements stand for, which the engine reads as Excel reads a
// blank cell: "" where text is read, 0 where a number is.

import { calculateSheet } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, type Random } from "./seededRandom.ts";

type Written = string | number | boolean;

const WRITTEN: readonly Written[] = ["", "", "", '=""', 0, 1, 2.5, -3, "a", " b ", true, false, "=NA()"];
const ROWS = 5;
const KEY_COLUMN = 3;
const FORMULA_COLUMN = 9;
const FORMULA_SPACING = 7;
const BLANK_CELL = "H1";
const EMPTY: Written = "";

/** Column A of mixed cells, column D the keys 1..5 in some order; H1 and everything else blank. */
export interface GeneratedSheet {
  cells: Written[];
  keys: number[];
}

const shuffled = (random: Random, items: readonly number[]): number[] =>
  items.reduce<number[]>((order, item) => {
    const at = Math.floor(random() * (order.length + 1));
    return [...order.slice(0, at), item, ...order.slice(at)];
  }, []);

const ROW_NUMBERS = Array.from({ length: ROWS }, (_, index) => index + 1);

export const generatedSheet = (random: Random): GeneratedSheet => ({
  cells: ROW_NUMBERS.map(() => pick(random, WRITTEN)),
  keys: shuffled(random, ROW_NUMBERS),
});

/** A call answering elements, and what each element stands for: a reference, or a value written. */
export interface Producer {
  call: string;
  elements: string[];
}

const someRows = (random: Random): number[] => shuffled(random, ROW_NUMBERS).slice(0, 1 + Math.floor(random() * ROWS));

/** The producers over `sheet`: lifted INDEX and XLOOKUP (several elements and one), EXPAND's empty pad, and
 *  a scalar INDEX of a call holding a blank element. */
export function producers(sheet: GeneratedSheet, random: Random): Producer[] {
  const rows = someRows(random);
  const one = pick(random, ROW_NUMBERS);
  const keys = someRows(random);
  return [
    { call: `INDEX(A1:A${ROWS},{${rows.join(";")}})`, elements: rows.map((row) => `A${row}`) },
    { call: `INDEX(A1:A${ROWS},{${one}})`, elements: [`A${one}`] },
    { call: `XLOOKUP({${keys.join(";")}},D1:D${ROWS},A1:A${ROWS})`, elements: keys.map((key) => `A${sheet.keys.indexOf(key) + 1}`) },
    { call: "EXPAND({1;2},3,1,)", elements: ["(1)", "(2)", BLANK_CELL] },
    { call: "INDEX(EXPAND({1;2},3,1,),3)", elements: [BLANK_CELL] },
  ];
}

/** Readers taking each element on its own: the producer answers a column of them. */
const ELEMENT_READERS: readonly ((x: string) => string)[] = [
  (x) => `${x}&"x"`,
  (x) => `"x"&${x}`,
  (x) => `${x}&${x}`,
  (x) => `(${x})&"x"`,
  (x) => `-${x}&"x"`,
  (x) => `${x}*2&"x"`,
  (x) => `${x}+1`,
  (x) => `LEN(${x})`,
  (x) => `UPPER(${x})&"!"`,
  (x) => `TRIM(${x})&"|"`,
  (x) => `LEFT(${x},1)&"|"`,
  (x) => `REPT(${x},2)&"|"`,
  (x) => `CONCATENATE(${x},"!")`,
  (x) => `T(${x})`,
  (x) => `TEXT(${x},"0.0")`,
  (x) => `ISBLANK(${x})`,
  (x) => `ISNUMBER(${x})`,
  (x) => `ISTEXT(${x})`,
  (x) => `N(${x})`,
  (x) => `ABS(${x})`,
];

/** Readers taking every element at once, written over the producer or over the list of what they stand for. */
const LIST_READERS: readonly ((list: string) => string)[] = [
  (list) => `CONCAT(${list})`,
  (list) => `TEXTJOIN(",",TRUE,${list})`,
  (list) => `TEXTJOIN(",",FALSE,${list})`,
  (list) => `COUNT(${list})`,
  (list) => `SUM(${list})`,
];

/** A formula over the producer, the cells its answer is read from (one per element, down), and the formulas
 *  over what the elements stand for, one per cell. */
export interface ReadingPair {
  viaProducer: string;
  spill: number;
  viaElements: string[];
}

/** A call wrapped around a value it passes on (`IF(TRUE,x)`, `LET(v,x,v)`); the identity passes it on as written. */
export type PassingOn = (x: string) => string;

const AS_WRITTEN: PassingOn = (x) => x;

/** Each reader over the producer passed on through `through`, beside the reader over each element passed on alike. */
export function readingPairs(producer: Producer, through: PassingOn = AS_WRITTEN): ReadingPair[] {
  const { call, elements } = producer;
  const elementPairs = ELEMENT_READERS.map((reader) => ({
    viaProducer: `=${reader(through(call))}`,
    spill: elements.length,
    viaElements: elements.map((element) => `=${reader(through(element))}`),
  }));
  const listPairs = LIST_READERS.map((reader) => ({
    viaProducer: `=${reader(through(call))}`,
    spill: 1,
    viaElements: [`=${reader(elements.map(through).join(","))}`],
  }));
  return [...elementPairs, ...listPairs];
}

/** Each formula's answer: `spill` cells down from where it is written, far enough apart for any spill. */
export function answersOn(sheet: GeneratedSheet, formulas: readonly { formula: string; spill: number }[]): CellValue[][] {
  const height = ROWS + formulas.length * FORMULA_SPACING;
  const data = Array.from({ length: height }, () => Array.from({ length: FORMULA_COLUMN + 1 }, () => ({ v: EMPTY })));
  const write = (row: number, col: number, written: Written): void => {
    const cell = data[row]?.[col];
    if (cell) cell.v = written;
  };
  sheet.cells.forEach((written, row) => write(row, 0, written));
  sheet.keys.forEach((key, row) => write(row, KEY_COLUMN, key));
  formulas.forEach(({ formula }, index) => write(ROWS + index * FORMULA_SPACING, FORMULA_COLUMN, formula));
  const calculated = calculateSheet({ name: "S", data }, undefined, { skipFormatting: true }).data;
  return formulas.map(({ spill }, index) =>
    Array.from({ length: spill }, (_, down) => calculated[ROWS + index * FORMULA_SPACING + down]?.[FORMULA_COLUMN] ?? ""),
  );
}

/** One pair answered: the formula over the producer, its answer, and what the formulas over its elements answer. */
export interface AnsweredPair {
  formula: string;
  written: string[];
  viaProducer: CellValue[];
  viaElements: CellValue[];
}

/** Every pair answered on `sheet`, the formulas over a producer and over its elements calculated in two sheets. */
export function answeredPairs(sheet: GeneratedSheet, pairs: readonly ReadingPair[]): AnsweredPair[] {
  const viaProducer = answersOn(
    sheet,
    pairs.map(({ viaProducer: formula, spill }) => ({ formula, spill })),
  );
  const viaElements = answersOn(
    sheet,
    pairs.flatMap(({ viaElements: written }) => written.map((formula) => ({ formula, spill: 1 }))),
  ).flat();
  const offsets = pairs.reduce<number[]>((starts, pair, at) => [...starts, (starts[at] ?? 0) + pair.viaElements.length], [0]);
  return pairs.map((pair, at) => ({
    formula: pair.viaProducer,
    written: pair.viaElements,
    viaProducer: viaProducer[at] ?? [],
    viaElements: viaElements.slice(offsets[at], offsets[at + 1]),
  }));
}
