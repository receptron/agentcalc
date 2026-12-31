// Date text with a numeric month read as Mac ja-JP Excel reads it (#829). The expected serials of
// the examples are ja-JP Excel's recorded answers (formulon, value_date_text_* and datevalue_timevalue).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numericDateReading } from "../../src/engine/numericDateText.ts";
import { serialOfWrittenDay } from "../../src/engine/writtenDateParts.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { calculateSheet, errorCodeOf } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pinRecordingClock, RECORDING_YEAR } from "./recordingClock.ts";

const YEAR = 2026;
const read = (text: string): number | null | undefined => {
  const reading = numericDateReading(text, YEAR);
  return reading === null ? undefined : reading.serial;
};
const day = (year: number, month: number, date: number): number | null => serialOfWrittenDay(year, month, date);

describe("numericDateReading", () => {
  it("reads three short numbers as year/month/day, the year in its century", () => {
    assert.equal(read("1/2/3"), day(2001, 2, 3));
    assert.equal(read("29/1/1"), 47119);
    assert.equal(read("30/1/1"), 10959);
    assert.equal(read("32/1/1"), day(1932, 1, 1));
    assert.equal(read("29-03-15"), 47192);
    assert.equal(read("95-07-04"), 34884);
    assert.equal(read("26-01-01"), 46023);
  });

  it("tries no other order for three numbers, and refuses a long last one", () => {
    ["3/15/29", "1/13/26", "3-15-29", "1/2/2026", "2/3/2023", "02/03/2023", "31/12/2023", "13/2/2026", "1/2/0026", "10-12-1999", "3-2-2023", "1/2/026"].forEach(
      (text) => assert.equal(read(text), null, text),
    );
  });

  it("reads two numbers as month/day, else day/month, of the current year", () => {
    assert.equal(read("1/13"), day(YEAR, 1, 13));
    assert.equal(read("13/1"), day(YEAR, 1, 13));
    assert.equal(read("1 / 2"), day(YEAR, 1, 2));
    assert.equal(read("02/1"), day(YEAR, 2, 1));
  });

  it("reads two numbers as year/month when the first is no month and no day/month reading holds", () => {
    assert.equal(read("31/4"), 11414);
    assert.equal(read("32/1"), 11689);
    assert.equal(read("32/12"), day(1932, 12, 1));
    ["2/30", "12/32", "1/0", "0/1", "1/2026", "1/202"].forEach((text) => assert.equal(read(text), null, text));
  });

  it("reads four digits and a month as that month's first day", () => {
    assert.equal(read("2026/1"), 46023);
    assert.equal(read("2026 / 12"), day(2026, 12, 1));
    assert.equal(read("2026/13"), null);
  });

  it("leaves every other text to the other readers", () => {
    ["2026/1/2", "2026-01-01", "1-2", "1.2.3", "1/2/3 1:30", " 1/2", "1/2 ", "Jan 2", "1//2", "", "123/4", "1/2/3/4", "１/２"].forEach((text) =>
      assert.equal(read(text), undefined, JSON.stringify(text)),
    );
  });
});

// Generated texts against the rule stated independently: three numbers are year/month/day, two
// are month/day, day/month, then year/month.
const SEPARATORS = ["/", "-"];
const DECIMAL = 10;
const HALF = 0.5;
const digits = (random: Random, width: number): string => String(Math.floor(random() * DECIMAL ** width)).padStart(random() < HALF ? width : 1, "0");
const CASES = 3000;
const SHORT = 2;
const MONTHS = 12;
const PIVOT = 30;
const CENTURY_2000 = 2000;
const CENTURY_1900 = 1900;

const centuryYear = (written: string): number => {
  const year = Number(written);
  if (written.length > SHORT) return year;
  return year < PIVOT ? CENTURY_2000 + year : CENTURY_1900 + year;
};

function expectedOfThree(year: string, month: string, date: string): number | null {
  return date.length > SHORT ? null : day(centuryYear(year), Number(month), Number(date));
}

function expectedOfTwo(first: string, second: string): number | null {
  if (second.length > SHORT) return null;
  const [a, b] = [Number(first), Number(second)];
  return day(YEAR, a, b) ?? day(YEAR, b, a) ?? (a > MONTHS ? day(centuryYear(first), b, 1) : null);
}

describe("numericDateReading over generated texts", () => {
  it("matches the rule for three and two numbers", () => {
    const random = seededRandom(829);
    Array.from({ length: CASES }, () => {
      const [first, second] = [digits(random, 2), digits(random, 2)];
      const last = digits(random, pick(random, [1, 2, 4]));
      const three = random() < HALF;
      const text = three ? `${first}${pick(random, SEPARATORS)}${second}${pick(random, SEPARATORS)}${last}` : `${first}/${second}`;
      return { text, expected: three ? expectedOfThree(first, second, last) : expectedOfTwo(first, second) };
    }).forEach(({ text, expected }) => assert.equal(read(text), expected, text));
  });
});

// The readers of formula text all take a claimed text as the rule reads it, month first.
const ENGINE_CASES = 200;
/** What `formula` answers alone in A1, unformatted, an error as its code. */
function answerOf(formula: string): CellValue {
  const sheet = { name: "S", data: [[{ v: formula }]] };
  const value = calculateSheet(sheet, [sheet], { skipFormatting: true }).data[0]?.[0] ?? "";
  return errorCodeOf(value) ?? value;
}

const READERS: readonly [string, (text: string) => string][] = [
  ["VALUE", (text) => `=VALUE("${text}")`],
  ["DATEVALUE", (text) => `=DATEVALUE("${text}")`],
  ["arithmetic", (text) => `="${text}"+0`],
  ["a date argument", (text) => `=EDATE("${text}",0)`],
];

describe("formula text readers over generated numeric-month dates", () => {
  pinRecordingClock();

  it("answer the rule's serial, or #VALUE! where it reads no date", () => {
    const random = seededRandom(8290);
    Array.from({ length: ENGINE_CASES }, () => {
      const parts = [digits(random, 2), digits(random, 2), digits(random, pick(random, [1, 2, 4]))];
      return random() < HALF ? parts.join(pick(random, SEPARATORS)) : `${parts[0]}/${parts[1]}`;
    }).forEach((text) => {
      const serial = numericDateReading(text, RECORDING_YEAR)?.serial ?? "#VALUE!";
      READERS.forEach(([name, formula]) => assert.equal(answerOf(formula(text)), serial, `${name} ${text}`));
    });
  });
});
