/**
 * Japan's national holidays for one year of 1980–2050, as the holidays package (0.110) computes them:
 * the fixed and Happy Monday days, the equinox days by its formula, the substitute holiday (振替休日)
 * on the next day that is neither a weekend nor a holiday, the citizens' holiday (国民の休日) between two
 * holidays, and the one-off days of 1989, 1990, 1993 and 2019.
 */

import {
  addHoliday,
  dateOf,
  holidayRows,
  holidayYear,
  isHoliday,
  isWeekend,
  MONDAY,
  nthWeekdayOf,
  SUNDAY,
  type HolidayRow,
  type HolidayYear,
} from "./holiday-rules-math";
import { civilFromSerial, weekdayOfSerial } from "../serialCalendar";

const SUBSTITUTE = "振替休日";
const CITIZENS = "国民の休日";
const SEPTEMBER = 9;

/** One holiday rule: the date it falls on in a year, or null in a year without it. */
type DayRule = (year: number) => number | null;

const fixed =
  (month: number, day: number): DayRule =>
  (year) =>
    dateOf(year, month, day);
const happyMonday =
  (month: number, nth: number): DayRule =>
  (year) =>
    nthWeekdayOf(year, month, MONDAY, nth);
/** `rule` from `from` on, else `before` (which may be null: no holiday). */
const since =
  (from: number, rule: DayRule, before: DayRule | null = null): DayRule =>
  (year) =>
    year >= from ? rule(year) : (before?.(year) ?? null);
/** The moved date of a year in `moved`, else `usual`. */
const movedIn =
  (moved: Readonly<Record<number, readonly [number, number]>>, usual: DayRule): DayRule =>
  (year) => {
    const date = moved[year];
    return date === undefined ? usual(year) : dateOf(year, date[0], date[1]);
  };

/** 春分の日: 20 March, the 21st and 19th in the years the package's formula gives. */
function vernalEquinox(year: number): number {
  const remainder = year % 4;
  const late = (remainder === 0 && year <= 1956) || (remainder === 1 && year <= 1989) || (remainder === 2 && year <= 2022) || (remainder === 3 && year <= 2055);
  const early = remainder === 0 && year >= 2092;
  return dateOf(year, 3, late ? 21 : early ? 19 : 20);
}

/** 秋分の日: 23 September, the 24th and 22nd in the years the package's formula gives. */
function autumnalEquinox(year: number): number {
  const remainder = year % 4;
  const late = remainder === 3 && year <= 1979;
  const early = (remainder === 0 && year >= 2012) || (remainder === 1 && year >= 2045) || (remainder === 2 && year >= 2078);
  return dateOf(year, SEPTEMBER, late ? 24 : early ? 22 : 23);
}

const emperorsBirthday: DayRule = (year) => (year === 2019 ? null : since(2020, fixed(2, 23), since(1989, fixed(12, 23), fixed(4, 29)))(year));
const sportsDayName = (year: number): string => (year >= 2020 ? "スポーツの日" : "体育の日");

/** The national holidays in the package's order, each a name (or a name by year) and its rule. */
const NATIONAL_HOLIDAYS: readonly (readonly [string | ((year: number) => string), DayRule])[] = [
  ["元日", fixed(1, 1)],
  ["成人の日", since(2000, happyMonday(1, 2), fixed(1, 15))],
  ["建国記念の日", fixed(2, 11)],
  ["天皇誕生日", emperorsBirthday],
  ["春分の日", vernalEquinox],
  ["昭和の日", since(2007, fixed(4, 29))],
  ["憲法記念日", fixed(5, 3)],
  ["みどりの日", since(2007, fixed(5, 4), since(1989, fixed(4, 29)))],
  ["こどもの日", fixed(5, 5)],
  ["海の日", since(2003, movedIn({ 2020: [7, 23], 2021: [7, 22] }, happyMonday(7, 3)), since(1996, fixed(7, 20)))],
  ["山の日", since(2016, movedIn({ 2020: [8, 10], 2021: [8, 8] }, fixed(8, 11)))],
  ["敬老の日", since(2003, happyMonday(SEPTEMBER, 3), fixed(SEPTEMBER, 15))],
  ["秋分の日", autumnalEquinox],
  [sportsDayName, since(2000, movedIn({ 2020: [7, 24], 2021: [7, 23] }, happyMonday(10, 2)), fixed(10, 10))],
  ["文化の日", fixed(11, 3)],
  ["勤労感謝の日", fixed(11, 23)],
];

/** The one-off days by year: the Shōwa funeral, the enthronements and the Crown Prince's wedding. */
const SPECIAL_DAYS: Readonly<Record<number, readonly (readonly [number, number, string])[]>> = {
  1989: [[2, 24, "大喪の礼"]],
  1990: [[11, 12, "即位礼正殿の儀"]],
  1993: [[6, 9, "結婚の儀"]],
  2019: [
    [5, 1, "天皇の即位の日"],
    [10, 22, "即位礼正殿の儀が行われる日"],
    [4, 30, CITIZENS],
    [5, 2, CITIZENS],
  ],
};

/** Adds the national holidays; answers their dates, which a substitute holiday may follow. */
function addNationalHolidays(list: HolidayYear): number[] {
  return NATIONAL_HOLIDAYS.flatMap(([name, rule]) => {
    const date = rule(list.year);
    return date === null ? [] : [addHoliday(list, date, typeof name === "string" ? name : name(list.year))];
  });
}

/** The first day after `serial`, in its year, that is neither a weekend nor a holiday; null past the year. */
function nextWorkday(list: HolidayYear, serial: number): number | null {
  const following = serial + 1;
  if (civilFromSerial(following).year !== list.year) return null;
  return isHoliday(list, following) || isWeekend(following) ? nextWorkday(list, following) : following;
}

/** 振替休日: a holiday on a Sunday is followed by one on the next workday, taken in date order. */
const addSubstitutes = (list: HolidayYear, nationalDays: readonly number[]): void =>
  nationalDays
    .toSorted((left, right) => left - right)
    .filter((serial) => weekdayOfSerial(serial) === SUNDAY)
    .forEach((serial) => {
      const workday = nextWorkday(list, serial);
      if (workday !== null) addHoliday(list, workday, SUBSTITUTE);
    });

/** 国民の休日: until 2006, 4 May unless a Sunday or Monday; from 2007, a day in September between two holidays. */
function addCitizensHoliday(list: HolidayYear, nationalDays: readonly number[]): void {
  if (list.year <= 1985) return;
  if (list.year <= 2006) {
    const may4 = dateOf(list.year, 5, 4);
    if (weekdayOfSerial(may4) !== SUNDAY && weekdayOfSerial(may4) !== MONDAY) addHoliday(list, may4, CITIZENS);
    return;
  }
  const between = nationalDays.find((serial) => civilFromSerial(serial).month === SEPTEMBER && nationalDays.includes(serial + 2));
  if (between !== undefined) addHoliday(list, between + 1, CITIZENS);
}

/** Japan's holidays in `year`, by date. */
export function japanHolidays(year: number): HolidayRow[] {
  const list = holidayYear(year);
  const nationalDays = addNationalHolidays(list);
  addSubstitutes(list, nationalDays);
  addCitizensHoliday(list, nationalDays);
  (SPECIAL_DAYS[year] ?? []).forEach(([month, day, name]) => addHoliday(list, dateOf(year, month, day), name));
  return holidayRows(list);
}
