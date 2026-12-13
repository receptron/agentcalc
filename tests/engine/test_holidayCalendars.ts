// HOLIDAYS, which Excel and Google Sheets do not have. Every calendar and year it supports is checked
// against the holidays package 0.110 (fixtures/holiday-calendars-reference.json and, for the US states and
// territories, fixtures/holiday-calendars-us-reference.json, from
// tests/tools/generate_holiday_calendars_reference.py), through the rules and through the formula; the
// errors both ways; WORKDAY and NETWORKDAYS reading it; and generated years against the rules each
// calendar must keep. Generated cases print their seed; rerun one with HOLIDAY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { serialFromCivil, weekdayOfSerial, civilFromSerial } from "../../src/engine/serialCalendar.ts";
import {
  FIRST_HOLIDAY_YEAR,
  HOLIDAY_CALENDAR_CODES,
  holidayCalendarOf,
  holidaysBetween,
  LAST_HOLIDAY_YEAR,
  type HolidayCalendar,
} from "../../src/engine/functions/holiday-calendars-math.ts";
import { easterSunday, lastWeekdayOf, nthWeekdayOf } from "../../src/engine/functions/holiday-rules-math.ts";

type ReferenceRow = [string, string];
type ReferenceCalendars = Record<string, Record<string, ReferenceRow[]>>;

const isReferenceRow = (value: unknown): value is ReferenceRow => Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === "string");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isYearTable = (value: unknown): value is Record<string, ReferenceRow[]> =>
  isRecord(value) && Object.values(value).every((rows) => Array.isArray(rows) && rows.every(isReferenceRow));
const isReferenceCalendars = (value: unknown): value is ReferenceCalendars => isRecord(value) && Object.values(value).every(isYearTable);

function referenceCalendars(): ReferenceCalendars {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/holiday-calendars-reference.json", import.meta.url), "utf8"));
  const calendars: unknown = isRecord(parsed) ? parsed["calendars"] : undefined;
  assert.ok(isReferenceCalendars(calendars), "the fixture holds calendars of [date, name] rows");
  return calendars;
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((part) => typeof part === "string");
const isPackedYears = (value: unknown): value is Record<string, string> => isRecord(value) && Object.values(value).every((rows) => typeof rows === "string");
const isPackedCalendars = (value: unknown): value is Record<string, Record<string, string>> => isRecord(value) && Object.values(value).every(isPackedYears);

/** One `MMDD:index` pair of the US fixture as a [date, name] row of `year`. */
function unpackedRow(pair: string, year: string, names: readonly string[]): ReferenceRow {
  const [monthDay = "", at = ""] = pair.split(":");
  const name = names[Number(at)];
  assert.ok(monthDay.length === 4 && name !== undefined, `the pair ${pair} names a date and a name`);
  return [`${year}-${monthDay.slice(0, 2)}-${monthDay.slice(2)}`, name];
}

/** The US subdivisions' fixture, unpacked into the shape of the other one. */
function usReferenceCalendars(): ReferenceCalendars {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/holiday-calendars-us-reference.json", import.meta.url), "utf8"));
  const names: unknown = isRecord(parsed) ? parsed["names"] : undefined;
  const calendars: unknown = isRecord(parsed) ? parsed["calendars"] : undefined;
  assert.ok(isStringArray(names) && isPackedCalendars(calendars), "the US fixture holds names and packed years");
  return Object.fromEntries(
    Object.entries(calendars).map(([code, years]) => [
      code,
      Object.fromEntries(
        Object.entries(years).map(([year, packed]) => [year, packed === "" ? [] : packed.split(" ").map((pair) => unpackedRow(pair, year, names))]),
      ),
    ]),
  );
}

const REFERENCE: ReferenceCalendars = { ...referenceCalendars(), ...usReferenceCalendars() };

/** The serial of an ISO date. */
const serialOfIso = (iso: string): number => {
  const [year = 0, month = 0, day = 0] = iso.split("-").map(Number);
  return serialFromCivil(year, month, day);
};

const calendarFor = (code: string): HolidayCalendar => {
  const calendar = holidayCalendarOf(code);
  assert.ok(calendar !== null, `${code} is a calendar`);
  return calendar;
};

const referenceYear = (code: string, year: number): ReferenceRow[] => REFERENCE[code]?.[String(year)] ?? [];

describe("HOLIDAYS' calendars against the holidays package 0.110", () => {
  it("covers every calendar code and every supported year", () => {
    assert.deepEqual(Object.keys(REFERENCE).toSorted(), HOLIDAY_CALENDAR_CODES.toSorted());
    const supportedYears = Array.from({ length: LAST_HOLIDAY_YEAR - FIRST_HOLIDAY_YEAR + 1 }, (_, offset) => String(FIRST_HOLIDAY_YEAR + offset));
    Object.values(REFERENCE).forEach((years) => assert.deepEqual(Object.keys(years).toSorted(), supportedYears));
  });
  it("every calendar answers to 2050 but California, whose Diwali table ends in 2035", () => {
    HOLIDAY_CALENDAR_CODES.forEach((code) => assert.equal(calendarFor(code).lastYear, code === "US-CA" ? 2035 : LAST_HOLIDAY_YEAR, code));
    const diwaliYears = Object.entries(REFERENCE["US-CA"] ?? {}).filter(([, rows]) => rows.some(([, name]) => name.includes("Diwali")));
    assert.deepEqual(
      diwaliYears.map(([year]) => Number(year)),
      Array.from({ length: 10 }, (_, offset) => 2026 + offset),
    );
  });
  HOLIDAY_CALENDAR_CODES.forEach((code) => {
    it(`${code}: every date and name of every year it answers`, () =>
      Object.entries(REFERENCE[code] ?? {})
        .filter(([year]) => Number(year) <= calendarFor(code).lastYear)
        .forEach(([year, rows]) =>
          assert.deepEqual(
            calendarFor(code).holidaysIn(Number(year)),
            rows.map(([iso, name]) => ({ serial: serialOfIso(iso), name })),
            `${code} ${year}`,
          ),
        ));
  });
});

describe("HOLIDAYS as a formula", () => {
  it("spills a column of dates, the year's holidays in order", () =>
    assert.deepEqual(
      spilledBeside('=1*HOLIDAYS("JP", 2026)', [[]]),
      referenceYear("JP", 2026).map(([iso]) => [serialOfIso(iso)]),
    ));
  it("shows its dates as dates", () => assert.deepEqual(spilledBeside('=HOLIDAYS("JP", 2026)', [[]])[0], ["01/01/2026"]));
  it("spills dates and names with names TRUE, over a span of years", () => {
    const rows = [...referenceYear("GB-SCT", 2025), ...referenceYear("GB-SCT", 2026)];
    const table = 'HOLIDAYS("GB-SCT", 2025, 2026, TRUE)';
    assert.deepEqual(
      spilledBeside(`=1*CHOOSECOLS(${table}, 1)`, [[]]),
      rows.map(([iso]) => [serialOfIso(iso)]),
    );
    assert.deepEqual(
      spilledBeside(`=CHOOSECOLS(${table}, 2)`, [[]]),
      rows.map(([, name]) => [name]),
    );
  });
  it("reads the code without regard to case or surrounding spaces, and a fractional year truncated", () =>
    assert.deepEqual(spilledBeside('=1*HOLIDAYS(" us ", 2024.9)', [[]]), spilledBeside('=1*HOLIDAYS("US", 2024)', [[]])));
  it("is one column of dates when names is FALSE or left empty", () => {
    const dates = spilledBeside('=HOLIDAYS("JP", 2019)', [[]]);
    assert.deepEqual(spilledBeside('=HOLIDAYS("JP", 2019, 2019, FALSE)', [[]]), dates);
    assert.deepEqual(spilledBeside('=HOLIDAYS("JP", 2019, , )', [[]]), dates);
  });
  it("a US state's calendar, its code in any case", () => {
    const rows = referenceYear("US-CA", 2026);
    assert.deepEqual(
      spilledBeside('=CHOOSECOLS(HOLIDAYS("us-ca", 2026, 2026, TRUE), 2)', [[]]),
      rows.map(([, name]) => [name]),
    );
    assert.ok(rows.some(([iso, name]) => iso === "2026-11-08" && name === "Diwali"));
    assert.equal(formulaValue('=ROWS(HOLIDAYS("US-CA", 2035))'), referenceYear("US-CA", 2035).length);
  });
});

const errorCode = (formula: string): string | null => {
  const value = formulaValue(formula);
  return isSpreadsheetErrorValue(value) ? value.code : typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("HOLIDAYS' errors", () => {
  const cases: readonly (readonly [string, string])[] = [
    ['=HOLIDAYS("XX", 2026)', "#VALUE!"],
    ['=HOLIDAYS("US-XX", 2026)', "#VALUE!"],
    ['=HOLIDAYS("US-", 2026)', "#VALUE!"],
    ['=HOLIDAYS("US-FM", 2026)', "#VALUE!"],
    ['=HOLIDAYS("CA", 2026)', "#VALUE!"],
    ['=HOLIDAYS("US-CA", 2036)', "#NUM!"],
    ['=HOLIDAYS("US-CA", 2030, 2036)', "#NUM!"],
    ['=HOLIDAYS("GB-", 2026)', "#VALUE!"],
    ['=HOLIDAYS("", 2026)', "#VALUE!"],
    ["=HOLIDAYS(81, 2026)", "#VALUE!"],
    ["=HOLIDAYS(TRUE, 2026)", "#VALUE!"],
    ['=HOLIDAYS("JP", 1979)', "#NUM!"],
    ['=HOLIDAYS("JP", 2051)', "#NUM!"],
    ['=HOLIDAYS("JP", 2050, 2051)', "#NUM!"],
    ['=HOLIDAYS("JP", 2027, 2026)', "#NUM!"],
    ['=HOLIDAYS("JP", -2026)', "#NUM!"],
    ['=HOLIDAYS("JP", "abc")', "#VALUE!"],
    ['=HOLIDAYS("JP", 2026, "abc")', "#VALUE!"],
    ['=HOLIDAYS("JP", 2026, 2026, "maybe")', "#VALUE!"],
    ["=HOLIDAYS(1/0, 2026)", "#DIV/0!"],
    ['=HOLIDAYS("JP", NA())', "#N/A"],
    ['=HOLIDAYS("XX", 1/0)', "#VALUE!"],
    ['=HOLIDAYS("JP", 1/0, 1979)', "#DIV/0!"],
  ];
  cases.forEach(([formula, code]) => {
    it(`${formula} is ${code}`, () => assert.equal(errorCode(formula), code));
  });
  it("a range or an array of codes is #VALUE!, not one calendar per code", () => {
    assert.deepEqual(spilledBeside("=HOLIDAYS(A1:A2, 2026)", [["JP"], ["US"]]), [["#VALUE!"]]);
    assert.equal(errorCode('=HOLIDAYS({"JP","US"}, 2026)'), "#VALUE!");
  });
  it("takes two to four arguments", () => {
    assert.ok(errorCode('=HOLIDAYS("JP")') !== null);
    assert.ok(errorCode('=HOLIDAYS("JP", 2026, 2026, TRUE, 1)') !== null);
  });
  it("answers in the years at both ends of the supported span", () => {
    [FIRST_HOLIDAY_YEAR, LAST_HOLIDAY_YEAR].forEach((year) => assert.equal(errorCode(`=HOLIDAYS("JP", ${year})`), null));
    assert.equal(holidaysBetween(calendarFor("JP"), FIRST_HOLIDAY_YEAR - 1, FIRST_HOLIDAY_YEAR), null);
    assert.equal(holidaysBetween(calendarFor("JP"), 2026.5, 2027), null);
  });
});

/** Weekdays from `from` to `to`, both included, less the holidays among them, counted day by day. */
const countedWorkdays = (from: number, to: number, holidays: ReadonlySet<number>): number =>
  Array.from({ length: to - from + 1 }, (_, offset) => from + offset).filter((day) => weekdayOfSerial(day) % 6 !== 0 && !holidays.has(day)).length;

describe("WORKDAY and NETWORKDAYS with HOLIDAYS", () => {
  it("WORKDAY skips Japan's Golden Week", () =>
    assert.equal(formulaValue('=1*WORKDAY(DATE(2026,4,28), 3, HOLIDAYS("JP", 2026))'), serialFromCivil(2026, 5, 7)));
  it("NETWORKDAYS counts a year's working days", () => {
    const holidays = new Set(referenceYear("JP", 2026).map(([iso]) => serialOfIso(iso)));
    const [from, to] = [serialFromCivil(2026, 1, 1), serialFromCivil(2026, 12, 31)];
    assert.equal(formulaValue('=NETWORKDAYS(DATE(2026,1,1), DATE(2026,12,31), HOLIDAYS("JP", 2026))'), countedWorkdays(from, to, holidays));
  });
  it("the .INTL forms read it too", () => assert.equal(formulaValue('=NETWORKDAYS.INTL(DATE(2026,12,21), DATE(2026,12,31), 1, HOLIDAYS("GB-SCT", 2026))'), 7));
  it("an error from HOLIDAYS is WORKDAY's answer", () => assert.equal(errorCode('=WORKDAY(DATE(2026,1,1), 5, HOLIDAYS("JP", 2051))'), "#NUM!"));
});

const THURSDAY = 4;
const MONDAY = 1;
/** The holidays every US calendar keeps, with their dates. */
const US_CORE_HOLIDAYS: readonly (readonly [string, (year: number) => number])[] = [
  ["New Year's Day", (year) => serialFromCivil(year, 1, 1)],
  ["Memorial Day", (year) => lastWeekdayOf(year, 5, MONDAY)],
  ["Independence Day", (year) => serialFromCivil(year, 7, 4)],
  ["Labor Day", (year) => nthWeekdayOf(year, 9, MONDAY, 1)],
  ["Thanksgiving Day", (year) => nthWeekdayOf(year, 11, THURSDAY, 4)],
  ["Christmas Day", (year) => serialFromCivil(year, 12, 25)],
];

const SEED = Number(process.env["HOLIDAY_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const DAYS_PER_WEEK = 7;

/** Whether `serial` is a Saturday or Sunday. */
const onWeekend = (serial: number): boolean => weekdayOfSerial(serial) % 6 === 0;

describe(`HOLIDAYS over generated years (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const draws = Array.from({ length: TRIALS }, () => {
    const code = pick(random, HOLIDAY_CALENDAR_CODES);
    return { code, year: FIRST_HOLIDAY_YEAR + Math.floor(random() * (calendarFor(code).lastYear - FIRST_HOLIDAY_YEAR + 1)) };
  });
  it("each year's dates lie in the year, strictly ascending, each with a name", () =>
    draws.forEach(({ code, year }) => {
      const rows = calendarFor(code).holidaysIn(year);
      rows.forEach(({ serial, name }, index) => {
        assert.equal(civilFromSerial(serial).year, year, `${code} ${year}`);
        assert.ok(name.length > 0 && (index === 0 || serial > (rows[index - 1]?.serial ?? 0)), `${code} ${year}`);
      });
    }));
  it("a span of years is the years one after another", () =>
    draws.forEach(({ code, year }) => {
      const last = Math.min(year + 2, calendarFor(code).lastYear);
      const single = Array.from({ length: last - year + 1 }, (_, offset) => calendarFor(code).holidaysIn(year + offset)).flat();
      assert.deepEqual(holidaysBetween(calendarFor(code), year, last), single);
    }));
  it("Japan: a holiday on a Sunday is followed by 振替休日 on the next day that is no holiday", () =>
    draws.forEach(({ year }) => {
      const rows = calendarFor("JP").holidaysIn(year);
      const dates = new Set(rows.map(({ serial }) => serial));
      rows
        .filter(({ serial, name }) => weekdayOfSerial(serial) === 0 && name !== "振替休日")
        .forEach(({ serial }) => {
          const substitute = rows.find((row) => row.serial > serial && row.name === "振替休日");
          assert.ok(substitute !== undefined, `JP ${year}`);
          Array.from({ length: substitute.serial - serial - 1 }, (_, offset) => serial + 1 + offset).forEach((day) => assert.ok(dates.has(day), `JP ${year}`));
        });
    }));
  it("the US and the UK observe a weekend holiday on a weekday", () =>
    draws.forEach(({ code, year }) =>
      calendarFor(code)
        .holidaysIn(year)
        .filter(({ name }) => name.endsWith("(observed)"))
        .forEach(({ serial }) => assert.ok(!onWeekend(serial), `${code} ${year}`)),
    ));
  it("every US calendar keeps the holidays all of them share, under their names", () =>
    draws
      .filter(({ code }) => code.startsWith("US"))
      .forEach(({ code, year }) => {
        const named = new Map(
          calendarFor(code)
            .holidaysIn(year)
            .map(({ serial, name }) => [serial, name.split("; ")]),
        );
        US_CORE_HOLIDAYS.forEach(([name, date]) => assert.ok(named.get(date(year))?.includes(name), `${code} ${year} ${name}`));
      }));
  it("WORKDAY over HOLIDAYS answers as over the same dates typed into a range", () =>
    draws.slice(0, TRIALS / 10).forEach(({ code, year }) => {
      const column = spilledBeside(`=1*HOLIDAYS("${code}", ${year})`, [[]]);
      const start = serialFromCivil(year, 1, 1) + Math.floor(random() * 300);
      const days = Math.floor(random() * 40) - 20;
      const viaHolidays = formulaValue(`=1*WORKDAY(${start}, ${days}, HOLIDAYS("${code}", ${year}))`);
      const viaArray = formulaValue(`=1*WORKDAY(${start}, ${days}, {${column.map(([serial]) => String(serial)).join(";")}})`);
      assert.equal(viaHolidays, viaArray, `${code} ${year} ${start} ${days}`);
    }));
});

describe("the date rules behind the calendars", () => {
  it("Easter Sunday on known years", () =>
    [
      [2024, 3, 31],
      [2025, 4, 20],
      [2038, 4, 25],
      [2008, 3, 23],
    ].forEach(([year = 0, month = 0, day = 0]) => assert.equal(easterSunday(year), serialFromCivil(year, month, day))));
  it("the nth and last weekday of a month fall on that weekday, inside the month", () =>
    Array.from({ length: 12 * DAYS_PER_WEEK }, (_, index) => ({ month: (index % 12) + 1, weekday: index % DAYS_PER_WEEK })).forEach(({ month, weekday }) => {
      const first = nthWeekdayOf(2026, month, weekday, 1);
      const last = lastWeekdayOf(2026, month, weekday);
      assert.equal(weekdayOfSerial(first), weekday);
      assert.equal(weekdayOfSerial(last), weekday);
      assert.ok(civilFromSerial(first).day <= DAYS_PER_WEEK && civilFromSerial(last + DAYS_PER_WEEK).month !== month);
    }));
});
