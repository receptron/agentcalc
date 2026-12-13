/**
 * Each US state's and territory's own public holidays for 1980–2050, as the holidays package (0.110)
 * adds them on top of the holidays every US calendar keeps (holidays-us-math.ts). Everything is a rule
 * but California's Diwali, a lunisolar date the package takes from a published table that ends in 2035.
 */

import { weekdayOfSerial } from "../serialCalendar";
import { dateOf, MONDAY, SATURDAY, SUNDAY, THURSDAY, type ShiftRule } from "./holiday-rules-math";
import {
  between,
  DAY_AFTER_THANKSGIVING,
  day,
  daysAfter,
  ELECTION_DAY,
  evenYearsSince,
  fromEaster,
  FRIDAY,
  GOOD_FRIDAY,
  INAUGURATION_YEAR,
  last,
  movedFrom,
  nth,
  observedDay,
  on,
  renamed,
  SECOND_MONDAY_OF_OCTOBER,
  since,
  SUNDAY_TO_MONDAY,
  THIRD_MONDAY_OF_FEBRUARY,
  THIRD_MONDAY_OF_JANUARY,
  until,
  type UsHoliday,
} from "./holidays-us-rules-math";

const TUESDAY = 2;
const WEDNESDAY = 3;

/** California's Diwali, from the package's Hindu calendar table (its last year is the calendar's last). */
const DIWALI: Readonly<Record<number, readonly [number, number]>> = {
  2026: [11, 8],
  2027: [10, 29],
  2028: [10, 17],
  2029: [11, 5],
  2030: [10, 26],
  2031: [11, 14],
  2032: [11, 2],
  2033: [10, 22],
  2034: [11, 10],
  2035: [10, 30],
};
export const LAST_DIWALI_YEAR = 2035;
const diwali = (year: number): number => {
  const date = DIWALI[year];
  return date === undefined ? Number.NaN : dateOf(year, date[0], date[1]);
};

/** Georgia's and Indiana's Washington's Birthday: a day near Christmas, by Christmas's weekday. */
const WASHINGTON_NEAR_CHRISTMAS: ShiftRule = {
  [MONDAY]: 1,
  [TUESDAY]: -1,
  [WEDNESDAY]: -1,
  [THURSDAY]: 1,
  [FRIDAY]: -1,
  [SATURDAY]: -2,
  [SUNDAY]: -2,
};
const washingtonNearChristmas = day(
  "Washington's Birthday",
  (year) => dateOf(year, 12, 25) + (WASHINGTON_NEAR_CHRISTMAS[weekdayOfSerial(dateOf(year, 12, 25))] ?? 0),
);
const CHRISTMAS_EVE_OBSERVED: ShiftRule = { [FRIDAY]: -1, [SATURDAY]: -1, [SUNDAY]: -2 };
const christmasEve = (first: number): UsHoliday => ({
  name: "Christmas Eve",
  date: on(12, 24),
  when: since(first),
  observed: { rule: CHRISTMAS_EVE_OBSERVED, ownName: true },
});
const newYearsEve = (first: number): UsHoliday => observedDay("New Year's Eve", on(12, 31), since(first));

const lincolnsBirthday = (when?: (year: number) => boolean): UsHoliday => observedDay("Lincoln's Birthday", on(2, 12), when);
const presidentsDay = (name: string, when?: (year: number) => boolean): UsHoliday => day(name, THIRD_MONDAY_OF_FEBRUARY, when);
const goodFriday = day("Good Friday", GOOD_FRIDAY);
const electionDay = (when: (year: number) => boolean): UsHoliday => day("Election Day", ELECTION_DAY, when);
const dayAfterThanksgiving = (name: string, when?: (year: number) => boolean): UsHoliday => day(name, DAY_AFTER_THANKSGIVING, when);
const columbusOrIndigenous = (first: number, name = "Indigenous Peoples' Day"): UsHoliday =>
  day(renamed(first, name, "Columbus Day"), SECOND_MONDAY_OF_OCTOBER);
const inaugurationDay = observedDay("Inauguration Day", on(1, 20), INAUGURATION_YEAR, SUNDAY_TO_MONDAY);
const susanBAnthonyDay = (first: number): UsHoliday => day("Susan B. Anthony Day", on(2, 15), since(first));
const patriotsDay = day("Patriots' Day", nth(4, MONDAY, 3));
const EVEN_ELECTIONS = evenYearsSince(2008);

/** The PR holidays observed only from Sunday to Monday. */
const prDay = (name: string | ((year: number) => string), date: (year: number) => number, when?: (year: number) => boolean): UsHoliday =>
  observedDay(name, date, when, SUNDAY_TO_MONDAY);

const PUERTO_RICO: readonly UsHoliday[] = [
  day("Epiphany", on(1, 6)),
  day("Birthday of Eugenio María de Hostos", nth(1, MONDAY, 2), until(2014)),
  presidentsDay("George Washington Day", until(2014)),
  presidentsDay("George Washington Day, Presidents' Day, and the Puerto Rican Heroes Day", between(2015, 2015)),
  presidentsDay("George Washington Day, Presidents' Day, and the Day of the Hero and the Illustrious Woman of Puerto Rico", between(2016, 2018)),
  presidentsDay("George Washington Day, Presidents' Day, and the Day of the Women and Men Heroes of Puerto Rico", since(2019)),
  prDay("Emancipation Day", on(3, 22)),
  goodFriday,
  day("José de Diego Day", nth(4, MONDAY, 3), until(2014)),
  day("Luis Muñoz Rivera Day", nth(7, MONDAY, 3), until(2014)),
  prDay("Puerto Rico Constitution Day", on(7, 25)),
  day("José Celso Barbosa Day", nth(7, MONDAY, 4), until(1993)),
  prDay("José Celso Barbosa Day", on(7, 27), between(1994, 2014)),
  day("Columbus Day", SECOND_MONDAY_OF_OCTOBER, since(2014)),
  prDay("Columbus Day", on(10, 12), until(2013)),
  prDay("Veterans Day", on(11, 11)),
  prDay(
    renamed(2023, "Puerto Rican Identity Day", renamed(2014, "Puerto Rican Culture and Discovery of Puerto Rico Day", "Discovery of Puerto Rico Day")),
    on(11, 19),
  ),
];

/** Each subdivision's own holidays, in the package's order. */
export const STATE_HOLIDAYS: Readonly<Record<string, readonly UsHoliday[]>> = {
  AK: [
    day("Martin Luther King Jr.'s Birthday", THIRD_MONDAY_OF_JANUARY, since(1990)),
    lincolnsBirthday(until(1989)),
    presidentsDay("Presidents' Day", since(1990)),
    presidentsDay("Washington's Birthday", until(1989)),
    day("Seward's Day", last(3, MONDAY)),
    columbusOrIndigenous(2015),
    observedDay("Alaska Day", on(10, 18)),
  ],
  AL: [
    day("Martin Luther King, Jr & Robert E. Lee's Birthday", THIRD_MONDAY_OF_JANUARY, since(1986)),
    presidentsDay("George Washington & Thomas Jefferson's Birthday"),
    day("Confederate Memorial Day", nth(4, MONDAY, 4)),
    day("Jefferson Davis Birthday", nth(6, MONDAY, 1)),
    day(renamed(2000, "Columbus Day / American Indian Heritage Day / Fraternal Day", "Columbus Day / Fraternal Day"), SECOND_MONDAY_OF_OCTOBER),
  ],
  AR: [
    day(renamed(2018, "Martin Luther King Jr. Day", "Dr. Martin Luther King Jr. and Robert E. Lee's Birthdays"), THIRD_MONDAY_OF_JANUARY, since(1986)),
    presidentsDay("George Washington's Birthday and Daisy Gatson Bates Day"),
  ],
  AS: [
    observedDay("American Samoa Flag Day", on(4, 17)),
    observedDay("Manu'a Islands Cession Day", on(7, 16), since(1983)),
    day("White Sunday", nth(10, SUNDAY, 2)),
  ],
  AZ: [day("Dr. Martin Luther King Jr. / Civil Rights Day", THIRD_MONDAY_OF_JANUARY, since(1986)), presidentsDay("Lincoln/Washington Presidents' Day")],
  CA: [
    lincolnsBirthday(until(2009)),
    presidentsDay("Presidents' Day"),
    susanBAnthonyDay(2014),
    observedDay("Cesar Chavez Day", on(3, 31), since(1995), SUNDAY_TO_MONDAY),
    day("Columbus Day", SECOND_MONDAY_OF_OCTOBER, until(2008)),
    dayAfterThanksgiving("Day After Thanksgiving"),
    day("Diwali", diwali, between(2026, LAST_DIWALI_YEAR)),
  ],
  CO: [
    presidentsDay("Washington-Lincoln Day"),
    day("Cesar Chavez Day", on(3, 31), since(2001)),
    day("Frances Xavier Cabrini Day", nth(10, MONDAY, 1), since(2020)),
  ],
  CT: [lincolnsBirthday(), goodFriday],
  DC: [inaugurationDay, observedDay("Emancipation Day", on(4, 16), since(2005)), columbusOrIndigenous(2019)],
  DE: [
    goodFriday,
    presidentsDay("Washington's Birthday", until(1989)),
    presidentsDay("Presidents' Day", between(1990, 2009)),
    electionDay(EVEN_ELECTIONS),
    dayAfterThanksgiving("Day After Thanksgiving"),
  ],
  FL: [susanBAnthonyDay(2011), dayAfterThanksgiving("Friday After Thanksgiving")],
  GA: [
    day(renamed(2012, "Martin Luther King Jr. Day", "Robert E. Lee's Birthday"), THIRD_MONDAY_OF_JANUARY, since(1986)),
    day(renamed(2016, "State Holiday", "Confederate Memorial Day"), movedFrom(2020, GOOD_FRIDAY, nth(4, MONDAY, 4))),
    dayAfterThanksgiving("Robert E. Lee's Birthday", between(1986, 2015)),
    dayAfterThanksgiving("State Holiday", since(2016)),
    washingtonNearChristmas,
  ],
  GU: [
    day("Guam Discovery Day", nth(3, MONDAY, 1)),
    goodFriday,
    day("Liberation Day (Guam)", on(7, 21)),
    day("All Souls' Day", on(11, 2)),
    day("Lady of Camarin Day", on(12, 8)),
  ],
  HI: [
    presidentsDay("Presidents' Day"),
    observedDay("Prince Jonah Kuhio Kalanianaole Day", on(3, 26)),
    day("Kamehameha Day", on(6, 11), until(2010)),
    observedDay("Kamehameha Day", on(6, 11), since(2011)),
    day("Statehood Day", nth(8, FRIDAY, 3)),
    electionDay(EVEN_ELECTIONS),
  ],
  IA: [lincolnsBirthday()],
  ID: [
    day(renamed(2006, "Martin Luther King Jr. / Idaho Human Rights Day", "Martin Luther King Jr. Day"), THIRD_MONDAY_OF_JANUARY, since(1986)),
    presidentsDay("Presidents' Day"),
  ],
  IL: [lincolnsBirthday(), day("Casimir Pulaski Day", nth(3, MONDAY, 1)), electionDay(EVEN_ELECTIONS)],
  IN: [
    goodFriday,
    day("Primary Election Day", daysAfter(nth(5, MONDAY, 1), 1), evenYearsSince(2006, 2015)),
    electionDay(evenYearsSince(2008, 2015)),
    dayAfterThanksgiving("Lincoln's Birthday", since(2010)),
    washingtonNearChristmas,
  ],
  KS: [christmasEve(2013)],
  KY: [goodFriday, newYearsEve(2013)],
  LA: [day("Mardi Gras", fromEaster(-47)), goodFriday, electionDay(EVEN_ELECTIONS)],
  MA: [patriotsDay],
  MD: [inaugurationDay, presidentsDay("Presidents' Day"), dayAfterThanksgiving("American Indian Heritage Day", since(2008))],
  ME: [patriotsDay, columbusOrIndigenous(2019)],
  MI: [christmasEve(2013), newYearsEve(2013), electionDay(EVEN_ELECTIONS), dayAfterThanksgiving("Day After Thanksgiving", since(2017))],
  MN: [presidentsDay("Washington's and Lincoln's Birthday")],
  MO: [observedDay("Truman Day", on(5, 8))],
  MP: [
    observedDay("Commonwealth Covenant Day", on(3, 24)),
    goodFriday,
    day("Commonwealth Cultural Day", SECOND_MONDAY_OF_OCTOBER),
    electionDay(EVEN_ELECTIONS),
    observedDay("Citizenship Day", on(11, 4)),
    observedDay("Constitution Day", on(12, 8)),
    day("Election Day", on(11, 25), (year) => year === 2022),
  ],
  MS: [day("Dr. Martin Luther King Jr. and Robert E. Lee's Birthdays", THIRD_MONDAY_OF_JANUARY, since(1986)), day("Confederate Memorial Day", last(4, MONDAY))],
  MT: [presidentsDay("Lincoln's and Washington's Birthdays"), electionDay(EVEN_ELECTIONS)],
  NC: [
    goodFriday,
    dayAfterThanksgiving("Day After Thanksgiving"),
    christmasEve(2013),
    {
      name: "Day After Christmas",
      date: on(12, 26),
      when: since(2013),
      observed: { rule: { [MONDAY]: 1, [SATURDAY]: 2, [SUNDAY]: 1 }, ownName: true },
    },
  ],
  ND: [],
  NE: [day("Arbor Day", movedFrom(1989, last(4, FRIDAY), on(4, 22))), columbusOrIndigenous(2020)],
  NH: [
    day("Dr. Martin Luther King Jr. / Civil Rights Day", THIRD_MONDAY_OF_JANUARY, since(1986)),
    electionDay(EVEN_ELECTIONS),
    dayAfterThanksgiving("Day After Thanksgiving"),
  ],
  NJ: [lincolnsBirthday(), presidentsDay("Presidents Day"), goodFriday, electionDay(EVEN_ELECTIONS)],
  NM: [columbusOrIndigenous(2019), dayAfterThanksgiving("Presidents' Day")],
  NV: [observedDay("Nevada Day", movedFrom(2000, last(10, FRIDAY), on(10, 31))), dayAfterThanksgiving("Family Day")],
  NY: [lincolnsBirthday(), susanBAnthonyDay(2004), electionDay(evenYearsSince(2008, 2015))],
  OH: [presidentsDay("Washington-Lincoln Day")],
  OK: [presidentsDay("Presidents' Day"), dayAfterThanksgiving("Day After Thanksgiving")],
  OR: [presidentsDay("Presidents Day")],
  PA: [presidentsDay("Presidents' Day"), dayAfterThanksgiving("Day After Thanksgiving")],
  PR: PUERTO_RICO,
  RI: [day("Victory Day", nth(8, MONDAY, 2)), columbusOrIndigenous(2022, "Indigenous Peoples' Day / Columbus Day")],
  SC: [presidentsDay("President's Day"), day("Confederate Memorial Day", nth(4, MONDAY, 4))],
  SD: [day(renamed(1990, "Native Americans' Day", "Columbus Day"), SECOND_MONDAY_OF_OCTOBER)],
  TN: [presidentsDay("President's Day"), goodFriday],
  TX: [
    day("Confederate Memorial Day", on(1, 19)),
    presidentsDay("Presidents' Day"),
    day("Texas Independence Day", on(3, 2)),
    day("Cesar Chavez Day", on(3, 31), since(2000)),
    goodFriday,
    day("San Jacinto Day", on(4, 21)),
    day("Emancipation Day In Texas", on(6, 19)),
    day("Lyndon Baines Johnson Day", on(8, 27)),
    dayAfterThanksgiving("Friday After Thanksgiving"),
    christmasEve(1981),
    day("Day After Christmas", on(12, 26), since(1981)),
  ],
  UM: [],
  UT: [presidentsDay("Washington and Lincoln Day"), observedDay("Pioneer Day", on(7, 24))],
  VA: [
    day("Lee Jackson Day", movedFrom(2000, daysAfter(THIRD_MONDAY_OF_JANUARY, -3), movedFrom(1983, THIRD_MONDAY_OF_JANUARY, on(1, 19))), until(2020)),
    inaugurationDay,
    presidentsDay("George Washington Day"),
    columbusOrIndigenous(2020),
    electionDay(since(2020)),
    dayAfterThanksgiving("Day After Thanksgiving"),
  ],
  VI: [
    day("Three Kings Day", on(1, 6)),
    presidentsDay("Presidents' Day"),
    day("Transfer Day", on(3, 31)),
    day("Holy Thursday", fromEaster(-3)),
    goodFriday,
    day("Easter Monday", fromEaster(1)),
    day("Emancipation Day", on(7, 3)),
    day("Columbus Day and Puerto Rico Friendship Day", SECOND_MONDAY_OF_OCTOBER),
    day("Liberty Day", on(11, 1)),
    day("Christmas Second Day", on(12, 26)),
  ],
  VT: [presidentsDay("Presidents' Day"), day("Town Meeting Day", nth(3, TUESDAY, 1)), observedDay("Bennington Battle Day", on(8, 16))],
  WA: [presidentsDay("Presidents' Day"), dayAfterThanksgiving("Native American Heritage Day", since(2014))],
  WI: [susanBAnthonyDay(1976), christmasEve(2012), newYearsEve(2012)],
  WV: [
    presidentsDay("Presidents' Day"),
    observedDay("West Virginia Day", on(6, 20)),
    electionDay(EVEN_ELECTIONS),
    dayAfterThanksgiving("Day After Thanksgiving"),
  ],
  WY: [presidentsDay("President's Day")],
};
