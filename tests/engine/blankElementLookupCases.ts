// Lookups and criteria over a producer (blankElementTextCases.ts) beside the same calls over a range holding
// the cells the producer's elements stand for, copied into column F: a blank element is a blank cell there.
// Each lookup must answer alike over both.

import type { GeneratedSheet, Producer, ReadingPair } from "./blankElementTextCases.ts";
import type { Written } from "./spacedFormulaSheet.ts";
import { pick, type Random } from "./seededRandom.ts";

const REFERENCED_ROW = /^A(\d)$/;
const WRITTEN_NUMBER = /^\((-?\d+)\)$/;

/** What the cell an element stands for holds: the referenced cell's content, a number written, or nothing. */
function copiedCell(sheet: GeneratedSheet, element: string): Written {
  const row = REFERENCED_ROW.exec(element)?.[1];
  if (row !== undefined) return sheet.cells[Number(row) - 1] ?? "";
  const number = WRITTEN_NUMBER.exec(element)?.[1];
  return number === undefined ? "" : Number(number);
}

/** `sheet` with the cells `producer`'s elements stand for written down column F. */
export const withElementCopies = (sheet: GeneratedSheet, producer: Producer): GeneratedSheet => ({
  ...sheet,
  copies: producer.elements.map((element) => copiedCell(sheet, element)),
});

const BLANK_ELEMENT_VALUE = "INDEX(EXPAND({1;2},3,1,),3)";
const BLANK_CELL = "H1";

const LOOKUP_VALUES = ["0", '""', "1", "2", '"a"', "TRUE", "FALSE", BLANK_CELL, BLANK_ELEMENT_VALUE, '" b "', "2.5", "-3", '"*"', "9"];

const CRITERIA = ['""', '"="', '"<>"', "0", '"=0"', '">0"', '"<2"', '"a*"', '"<>a"', BLANK_CELL, BLANK_ELEMENT_VALUE, "TRUE"];

/** A lookup over the array `list` of `count` elements, for the lookup value `value`. */
type Lookup = (value: string, list: string, count: number) => string;

const LOOKUPS: readonly Lookup[] = [
  (value, list) => `MATCH(${value},${list},0)`,
  (value, list) => `MATCH(${value},${list},1)`,
  (value, list) => `MATCH(${value},${list},-1)`,
  (value, list) => `XMATCH(${value},${list})`,
  (value, list) => `XMATCH(${value},${list},1)`,
  (value, list) => `XMATCH(${value},${list},-1)`,
  (value, list) => `XMATCH(${value},${list},0,-1)`,
  (value, list) => `XMATCH(${value},${list},2)`,
  (value, list) => `XMATCH(${value},${list},1,2)`,
  (value, list, count) => `XLOOKUP(${value},${list},SEQUENCE(${count}))`,
  (value, list, count) => `XLOOKUP(${value},${list},SEQUENCE(${count}),"none",-1)`,
  (value, list) => `VLOOKUP(${value},${list},1,FALSE)&"|"`,
  (value, list) => `VLOOKUP(${value},${list},1,TRUE)&"|"`,
  (value, list) => `LOOKUP(${value},${list})&"|"`,
  (value, list, count) => `LOOKUP(${value},${list},SEQUENCE(${count}))`,
];

const CRITERIA_READERS: readonly Lookup[] = [
  (criteria, list) => `COUNTIF(${list},${criteria})`,
  (criteria, list, count) => `SUMIF(${list},${criteria},SEQUENCE(${count}))`,
  (criteria, list, count) => `AVERAGEIF(${list},${criteria},SEQUENCE(${count}))`,
  (criteria, list) => `COUNTIFS(${list},${criteria})`,
  (criteria, list, count) => `MAXIFS(SEQUENCE(${count}),${list},${criteria})`,
];

/** Each lookup and criteria reader over the producer, beside the same over the copies in column F. */
export function lookupPairs({ call, elements }: Producer, random: Random): ReadingPair[] {
  const copies = `F1:F${elements.length}`;
  const pairOf = (read: Lookup, value: string): ReadingPair => ({
    viaProducer: `=${read(value, call, elements.length)}`,
    spill: 1,
    viaElements: [`=${read(value, copies, elements.length)}`],
  });
  const values = [pick(random, LOOKUP_VALUES), pick(random, LOOKUP_VALUES), BLANK_ELEMENT_VALUE];
  const criteria = [pick(random, CRITERIA), pick(random, CRITERIA), '""'];
  return LOOKUPS.flatMap((read) => values.map((value) => pairOf(read, value))).concat(
    CRITERIA_READERS.flatMap((read) => criteria.map((value) => pairOf(read, value))),
  );
}

/** Each lookup over the copies with a blank element as its value, beside the same with a blank cell's reference. */
export const blankValuePairs = ({ elements }: Producer): ReadingPair[] =>
  LOOKUPS.concat(CRITERIA_READERS).map((read) => ({
    viaProducer: `=${read(BLANK_ELEMENT_VALUE, `F1:F${elements.length}`, elements.length)}`,
    spill: 1,
    viaElements: [`=${read(BLANK_CELL, `F1:F${elements.length}`, elements.length)}`],
  }));
