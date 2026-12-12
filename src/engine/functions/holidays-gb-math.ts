/**
 * The United Kingdom's bank holidays for one year of 1980–2050, as the holidays package (0.110) lists
 * them: the kingdom as a whole (no subdivision) and England, Northern Ireland, Scotland and Wales. A
 * holiday on a weekend is also observed on the Monday after (Christmas and Boxing Day on the Monday and
 * Tuesday), and the one-off days of jubilees, royal weddings, a funeral and a coronation are kept.
 */

import {
  addHoliday,
  addObserved,
  dateOf,
  easterSunday,
  holidayRows,
  holidayYear,
  lastWeekdayOf,
  MONDAY,
  nthWeekdayOf,
  SATURDAY,
  SUNDAY,
  type HolidayRow,
  type HolidayYear,
  type ShiftRule,
} from "./holiday-rules-math";

export type GbSubdivision = "ENG" | "NIR" | "SCT" | "WLS";
export const GB_SUBDIVISIONS: readonly GbSubdivision[] = ["ENG", "NIR", "SCT", "WLS"];

const TO_MONDAY: ShiftRule = { [SATURDAY]: 2, [SUNDAY]: 1 };
const TO_MONDAY_OR_TUESDAY: ShiftRule = { [SATURDAY]: 2, [SUNDAY]: 2 };
const SCOTTISH_NEW_YEAR_HOLIDAY: ShiftRule = { ...TO_MONDAY_OR_TUESDAY, [MONDAY]: 1 };
const observedLabel = (name: string): string => `${name} (observed)`;

/** Adds one holiday to a year's list. */
type HolidayRule = (list: HolidayYear) => void;

/** A date by rule; observed under `shift` off a weekend when one is given. */
const holiday =
  (name: string, date: (year: number) => number, shift?: ShiftRule): HolidayRule =>
  (list) => {
    const serial = addHoliday(list, date(list.year), name);
    if (shift !== undefined) addObserved(list, serial, shift, observedLabel(name));
  };
const on =
  (month: number, day: number) =>
  (year: number): number =>
    dateOf(year, month, day);
/** The usual date, or the moved one of a year in `moved`. */
const movedIn =
  (moved: Readonly<Record<number, readonly [number, number]>>, usual: (year: number) => number) =>
  (year: number): number => {
    const date = moved[year];
    return date === undefined ? usual(year) : dateOf(year, date[0], date[1]);
  };

const KINGDOM_HOLIDAYS: readonly HolidayRule[] = [
  holiday("Good Friday", (year) => easterSunday(year) - 2),
  holiday(
    "May Day",
    movedIn({ 1995: [5, 8], 2020: [5, 8] }, (year) => nthWeekdayOf(year, 5, MONDAY, 1)),
  ),
  holiday(
    "Spring Bank Holiday",
    movedIn({ 2002: [6, 4], 2012: [6, 4], 2022: [6, 2] }, (year) => lastWeekdayOf(year, 5, MONDAY)),
  ),
];

/** New Year's Day, Christmas and Boxing Day outside Scotland. */
const OUTSIDE_SCOTLAND: readonly HolidayRule[] = [
  holiday("New Year's Day", on(1, 1), TO_MONDAY),
  holiday("Christmas Day", on(12, 25), TO_MONDAY_OR_TUESDAY),
  holiday("Boxing Day", on(12, 26), TO_MONDAY_OR_TUESDAY),
];

const ENGLAND_AND_WALES: readonly HolidayRule[] = [
  holiday("Easter Monday", (year) => easterSunday(year) + 1),
  holiday("Late Summer Bank Holiday", (year) => lastWeekdayOf(year, 8, MONDAY)),
];

/** Scotland's New Year: the 2nd's holiday is observed first, then the 1st's. */
const scottishNewYear: HolidayRule = (list) => {
  const newYearsDay = addHoliday(list, dateOf(list.year, 1, 1), "New Year's Day");
  holiday("New Year Holiday", on(1, 2), SCOTTISH_NEW_YEAR_HOLIDAY)(list);
  addObserved(list, newYearsDay, TO_MONDAY, observedLabel("New Year's Day"));
};

/** Saint Andrew's Day, a bank holiday from 2006. */
const saintAndrewsDay: HolidayRule = (list) => {
  if (list.year >= 2006) holiday("Saint Andrew's Day", on(11, 30), TO_MONDAY)(list);
};

const SUBDIVISION_HOLIDAYS: Readonly<Record<GbSubdivision, readonly HolidayRule[]>> = {
  ENG: ENGLAND_AND_WALES,
  WLS: ENGLAND_AND_WALES,
  NIR: [...ENGLAND_AND_WALES, holiday("Saint Patrick's Day", on(3, 17), TO_MONDAY), holiday("Battle of the Boyne", on(7, 12), TO_MONDAY)],
  SCT: [
    scottishNewYear,
    holiday("Summer Bank Holiday", (year) => nthWeekdayOf(year, 8, MONDAY, 1)),
    saintAndrewsDay,
    holiday("Christmas Day", on(12, 25), TO_MONDAY_OR_TUESDAY),
    holiday("Boxing Day", on(12, 26), TO_MONDAY_OR_TUESDAY),
  ],
};

/** The one-off days by year, the kingdom's and Scotland's own. */
const SPECIAL_DAYS: Readonly<Record<number, readonly (readonly [number, number, string])[]>> = {
  1981: [[7, 29, "Wedding of Charles and Diana"]],
  1999: [[12, 31, "Millennium Celebrations"]],
  2002: [[6, 3, "Golden Jubilee of Elizabeth II"]],
  2011: [[4, 29, "Wedding of William and Catherine"]],
  2012: [[6, 5, "Diamond Jubilee of Elizabeth II"]],
  2022: [
    [6, 3, "Platinum Jubilee of Elizabeth II"],
    [9, 19, "State Funeral of Queen Elizabeth II"],
  ],
  2023: [[5, 8, "Coronation of Charles III"]],
};
const SCOTTISH_SPECIAL_DAYS: Readonly<Record<number, readonly (readonly [number, number, string])[]>> = {
  2026: [[6, 15, "Scotland's participation in the FIFA World Cup final"]],
};

const addSpecialDays = (list: HolidayYear, days: Readonly<Record<number, readonly (readonly [number, number, string])[]>>): void =>
  (days[list.year] ?? []).forEach(([month, day, name]) => addHoliday(list, dateOf(list.year, month, day), name));

/** The kingdom's holidays in `year` (no subdivision), or one subdivision's, by date. */
export function unitedKingdomHolidays(year: number, subdivision: GbSubdivision | null): HolidayRow[] {
  const list = holidayYear(year);
  const rules = [...KINGDOM_HOLIDAYS, ...(subdivision === "SCT" ? [] : OUTSIDE_SCOTLAND), ...(subdivision === null ? [] : SUBDIVISION_HOLIDAYS[subdivision])];
  rules.forEach((rule) => rule(list));
  addSpecialDays(list, SPECIAL_DAYS);
  if (subdivision === "SCT") addSpecialDays(list, SCOTTISH_SPECIAL_DAYS);
  return holidayRows(list);
}
