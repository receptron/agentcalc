/**
 * The United States' public holidays for one year of 1980–2050, as the holidays package (0.110) lists
 * them: the country with no subdivision (the federal holidays) or one of its states and territories.
 * Every calendar keeps the same core; the federal block (MLK Day, Washington's Birthday, Columbus Day,
 * Veterans Day) is kept or dropped by subdivision as the package does, then the subdivision's own
 * holidays (holidays-us-states-math.ts) are added. A holiday on a Saturday is observed the Friday
 * before and one on a Sunday the Monday after (Massachusetts: Sunday only); next year's New Year's Day
 * on a Saturday is observed on 31 December.
 */

import { weekdayOfSerial } from "../serialCalendar";
import { addHoliday, dateOf, holidayRows, holidayYear, MONDAY, THURSDAY, type HolidayRow } from "./holiday-rules-math";
import {
  addUsHoliday,
  day,
  FEDERAL_OBSERVED,
  last,
  nth,
  observedDay,
  on,
  SECOND_MONDAY_OF_OCTOBER,
  since,
  SUNDAY_TO_MONDAY,
  THIRD_MONDAY_OF_FEBRUARY,
  THIRD_MONDAY_OF_JANUARY,
  type UsHoliday,
  type UsHolidayYear,
} from "./holidays-us-rules-math";
import { STATE_HOLIDAYS } from "./holidays-us-states-math";

/** The package's US subdivisions, the codes after "US-". */
export const US_SUBDIVISIONS: readonly string[] = Object.keys(STATE_HOLIDAYS);

const NEW_YEARS_DAY = "New Year's Day";

/** The holidays every US calendar keeps after New Year's Day, in the package's order. */
const CORE_HOLIDAYS: readonly UsHoliday[] = [
  day("Memorial Day", last(5, MONDAY)),
  observedDay("Juneteenth National Independence Day", on(6, 19), since(2021)),
  observedDay("Independence Day", on(7, 4)),
  day("Labor Day", nth(9, MONDAY, 1)),
  day("Thanksgiving Day", nth(11, THURSDAY, 4)),
  observedDay("Christmas Day", on(12, 25)),
];

const codes = (list: string): ReadonlySet<string> => new Set(list.split(" "));
const WITHOUT_MLK_DAY = codes("AK AL AR AZ GA ID MS NH");
const WITHOUT_WASHINGTONS_BIRTHDAY = codes("AK AL AR DE FL GA IN NM PR VI");
/** Subdivisions that name the third Monday of February themselves. */
const OWN_FEBRUARY_NAME = codes("AZ CA CO HI ID MD MN MT NJ OH OK OR PA SC TN TX UT VA VT WA WV WY");
const WITH_COLUMBUS_DAY = codes("AS AZ CT GA ID IL IN MA MD MO MT NJ NY OH PA UT WV");

/** The federal block, as a subdivision (null: the country) keeps it. */
function federalBlock(subdivision: string | null): UsHoliday[] {
  const code = subdivision ?? "";
  const keepsWashington = !WITHOUT_WASHINGTONS_BIRTHDAY.has(code) && !OWN_FEBRUARY_NAME.has(code);
  return [
    ...(WITHOUT_MLK_DAY.has(code) ? [] : [day("Martin Luther King Jr. Day", THIRD_MONDAY_OF_JANUARY, since(1986))]),
    ...(keepsWashington ? [day("Washington's Birthday", THIRD_MONDAY_OF_FEBRUARY)] : []),
    ...(subdivision === null || WITH_COLUMBUS_DAY.has(code) ? [day("Columbus Day", SECOND_MONDAY_OF_OCTOBER)] : []),
    ...(code === "PR" ? [] : [observedDay("Veterans Day", on(11, 11))]),
  ];
}

/** Next year's New Year's Day, observed in this year when the calendar's rule moves it back into it. */
function addNextNewYearObserved(list: UsHolidayYear): void {
  const nextNewYear = dateOf(list.year + 1, 1, 1);
  const observed = nextNewYear + (list.observedRule[weekdayOfSerial(nextNewYear)] ?? 0);
  if (observed !== nextNewYear) addHoliday(list, observed, `${NEW_YEARS_DAY} (observed)`);
}

/** The public holidays in `year` of the country (subdivision null) or of one subdivision, by date. */
export function unitedStatesHolidays(year: number, subdivision: string | null): HolidayRow[] {
  const list: UsHolidayYear = { ...holidayYear(year), observedRule: subdivision === "MA" ? SUNDAY_TO_MONDAY : FEDERAL_OBSERVED };
  addUsHoliday(list, observedDay(NEW_YEARS_DAY, on(1, 1)));
  addNextNewYearObserved(list);
  const own = subdivision === null ? [] : (STATE_HOLIDAYS[subdivision] ?? []);
  [...CORE_HOLIDAYS, ...federalBlock(subdivision), ...own].forEach((holiday) => addUsHoliday(list, holiday));
  return holidayRows(list);
}
