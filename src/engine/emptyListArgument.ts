// How a function over a list of values reads an argument written empty, `AVERAGE(3,4,,6,7)`. Excel
// reads it as a value written there, as its recorded answers show: 0 for most (that AVERAGE is 4),
// #VALUE! for MODE, and PRODUCT leaves it out (`=PRODUCT(3,4,,6,7)` is 504).

/** What an empty argument is to the list function: the value 0, a #VALUE! error, or nothing. */
export type EmptyListReading = "zero" | "valueError" | "leftOut";

const READ_AS_ZERO: ReadonlySet<string> = new Set([
  "AVERAGE",
  "AVERAGEA",
  "MIN",
  "MINA",
  "MAX",
  "MAXA",
  "COUNT",
  "COUNTA",
  "MEDIAN",
  "AVEDEV",
  "DEVSQ",
  "KURT",
  "SKEW",
  "SKEW.P",
  "GEOMEAN",
  "HARMEAN",
  "STDEV",
  "STDEV.S",
  "STDEV.P",
  "STDEVP",
  "STDEVA",
  "STDEVPA",
  "VAR",
  "VAR.S",
  "VAR.P",
  "VARP",
  "VARA",
  "VARPA",
]);

const READ_AS_VALUE_ERROR: ReadonlySet<string> = new Set(["MODE", "MODE.SNGL", "MODE.MULT"]);

/** How the function named `name` reads an argument written empty among its list of values. */
export const emptyListReading = (name: string): EmptyListReading => {
  if (READ_AS_ZERO.has(name)) return "zero";
  return READ_AS_VALUE_ERROR.has(name) ? "valueError" : "leftOut";
};
