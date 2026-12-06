/**
 * A date written with its month by name and with its year, as Excel's VALUE reads it: `Jan 1, 2026`,
 * `Jan1, 2026`, `Jan 1 , 2026`, `Jan 1, 29` (spaces may stand before the comma, at least one must
 * follow it), or the day first with spaces or hyphens between the parts (`15 March 2024`,
 * `1-Jan-24`, `1-Jan 2026`). Without the comma (`Jan 1 2026`), or with one after a day first
 * (`2 Jan, 2026`), it is no date. A month name is three or more letters a full name starts with;
 * a two-digit year falls in its century. Pure.
 */

import { serialOfWrittenDay, writtenYear } from "./writtenDateParts";
import { monthOfPrefix } from "./yearlessDate";

const NAME_FIRST = /^([a-z]{3,9}) ?(\d{1,2}) *, +(\d{2}|\d{4})$/i;
// Both forms carry a year, so no current year ever stands in for one.
const NO_CURRENT_YEAR = 0;
const DAY_FIRST = /^(\d{1,2})(?: +| *- *)([a-z]{3,9})(?: +| *- *)(\d{2}|\d{4})$/i;

/** The month, day and written year of `text`, the name first or the day first; null when neither. */
function writtenParts(text: string): { name: string; day: string; year: string } | null {
  const [, name = "", day = "", year = ""] = NAME_FIRST.exec(text) ?? [];
  if (name !== "") return { name, day, year };
  const [, dayFirst = "", dayName = "", dayYear = ""] = DAY_FIRST.exec(text) ?? [];
  return dayFirst === "" ? null : { name: dayName, day: dayFirst, year: dayYear };
}

/** The serial of the month-name date `text` is, or null when it is none. */
export function monthNameDateSerial(text: string): number | null {
  const parts = writtenParts(text);
  const month = parts === null ? null : monthOfPrefix(parts.name);
  if (parts === null || month === null) return null;
  return serialOfWrittenDay(writtenYear(parts.year, NO_CURRENT_YEAR), month, Number(parts.day));
}
