import { emptyValueText } from "./letEmptyValue";

// Excel's Analysis ToolPak functions (once an add-in) answer #N/A for an argument written empty,
// `=EDATE(1,)` or `=COMPLEX(,1)`, where a built-in function reads it as a blank. Which places refuse
// one is data: a function's required places, or as many leading places as it names here. A built-in
// function's place reads an empty argument as the value written there, also data: `EMPTY_PLACE_READINGS`.

/** Every place refuses an empty argument: each one of a list function (`=GCD(,2)`) is a value. */
const EVERY_PLACE = Number.POSITIVE_INFINITY;

/** The functions whose places refuse beyond the required ones, and how many leading places do. */
const REFUSING_PLACES: Readonly<Record<string, number>> = {
  ERF: 2,
  GCD: EVERY_PLACE,
  LCM: EVERY_PLACE,
  MULTINOMIAL: EVERY_PLACE,
  IMSUM: EVERY_PLACE,
  IMPRODUCT: EVERY_PLACE,
};

/** Places that read an empty argument as left out though they come among the refusing ones:
 *  Microsoft's ACCRINT page says a left-out par is 1000. */
const LEFT_OUT_PLACES: Readonly<Record<string, readonly number[]>> = {
  ACCRINT: [4],
};

const DATE_FUNCTIONS = ["EDATE", "EOMONTH", "NETWORKDAYS", "NETWORKDAYS.INTL", "WORKDAY", "WORKDAY.INTL", "YEARFRAC", "WEEKNUM"];
const BOND_FUNCTIONS = ["ACCRINT", "ACCRINTM", "AMORLINC", "AMORDEGRC", "COUPNUM", "COUPDAYS", "COUPDAYBS", "COUPDAYSNC", "COUPNCD", "COUPPCD"];
const PRICE_FUNCTIONS = ["PRICE", "YIELD", "DURATION", "MDURATION", "ODDFPRICE", "ODDFYIELD", "ODDLPRICE", "ODDLYIELD"];
const RATE_FUNCTIONS = ["DISC", "YIELDDISC", "TBILLPRICE", "TBILLEQ", "TBILLYIELD", "INTRATE", "RECEIVED", "PRICEDISC", "PRICEMAT", "YIELDMAT"];
const CASH_FUNCTIONS = ["CUMIPMT", "CUMPRINC", "DOLLARDE", "DOLLARFR", "EFFECT", "NOMINAL", "FVSCHEDULE", "XNPV", "XIRR"];
const MATH_FUNCTIONS = ["MROUND", "RANDBETWEEN", "SERIESSUM", "QUOTIENT", "GCD", "LCM", "MULTINOMIAL", "FACTDOUBLE", "SQRTPI"];
const BASE_FUNCTIONS = ["DEC2BIN", "DEC2OCT", "DEC2HEX", "BIN2DEC", "BIN2OCT", "BIN2HEX", "OCT2BIN", "OCT2DEC", "OCT2HEX", "HEX2BIN", "HEX2DEC", "HEX2OCT"];
const SPECIAL_FUNCTIONS = ["DELTA", "GESTEP", "ERF", "BESSELJ", "BESSELY", "BESSELI", "BESSELK", "CONVERT"];
const COMPLEX_FUNCTIONS = ["COMPLEX", "IMSUM", "IMSUB", "IMPRODUCT", "IMDIV", "IMPOWER"];

const TOOLPAK_FUNCTIONS: ReadonlySet<string> = new Set([
  ...DATE_FUNCTIONS,
  ...BOND_FUNCTIONS,
  ...PRICE_FUNCTIONS,
  ...RATE_FUNCTIONS,
  ...CASH_FUNCTIONS,
  ...MATH_FUNCTIONS,
  ...BASE_FUNCTIONS,
  ...SPECIAL_FUNCTIONS,
  ...COMPLEX_FUNCTIONS,
]);

/** Whether `name` is one of the Analysis ToolPak's functions. */
export const isToolPakFunction = (name: string): boolean => TOOLPAK_FUNCTIONS.has(name);

/** The place of the first argument written empty that the function named `name` refuses, given the
 *  arguments as written and how many it requires; undefined when it refuses none. */
export const refusedEmptyArgument = (name: string, args: readonly string[], requiredCount: number): number | undefined => {
  if (!isToolPakFunction(name)) return undefined;
  const refusing = REFUSING_PLACES[name] ?? requiredCount;
  const leftOut = LEFT_OUT_PLACES[name] ?? [];
  const place = args.findIndex((arg, index) => index < refusing && !leftOut.includes(index) && arg.trim() === "");
  return place === -1 ? undefined : place;
};

const ZERO = "0";
const ONE = "1";
const FALSE = "FALSE";

/** Every one of `count` places reading an empty argument as 0, then a cumulative flag reading it as FALSE. */
const blankPlaces = (count: number, flag = false): Readonly<Record<number, string>> =>
  Object.fromEntries([...Array.from({ length: count }, (_, place) => [place, ZERO]), ...(flag ? [[count, FALSE]] : [])]);

/** What an empty argument in a place of a built-in function reads as, by place, as Excel's recorded
 *  answers show (`=DAYS(,5)` is -5, `=WEEKDAY(10,)` #NUM!, `=NORM.S.DIST(,)` the density at 0).
 *  TEXTJOIN reads an empty ignore_empty as TRUE: `=TEXTJOIN(",",,"a","","b")` is "a,b"; MAKEARRAY an empty
 *  count as 1 (`=MAKEARRAY(2,,LAMBDA(r,c,r))` is {1;2}), though a blank cell there is #VALUE!. */
const EMPTY_PLACE_READINGS: Readonly<Record<string, Readonly<Record<number, string>>>> = {
  DATE: blankPlaces(3),
  DAYS: blankPlaces(2),
  DAYS360: blankPlaces(2),
  DATEDIF: blankPlaces(2),
  WEEKDAY: blankPlaces(2),
  RANK: { 0: ZERO },
  LARGE: { 1: ZERO },
  QUARTILE: { 1: ZERO },
  TRIMMEAN: { 1: ZERO },
  "BINOM.DIST": blankPlaces(3, true),
  "BINOM.INV": { 1: ZERO, 2: ZERO },
  "CONFIDENCE.NORM": blankPlaces(3),
  "CONFIDENCE.T": blankPlaces(3),
  "EXPON.DIST": blankPlaces(2, true),
  "GAMMA.DIST": blankPlaces(3, true),
  "GAMMA.INV": blankPlaces(3),
  "LOGNORM.DIST": blankPlaces(3, true),
  "LOGNORM.INV": blankPlaces(3),
  "NORM.DIST": blankPlaces(3, true),
  "NORM.INV": blankPlaces(3),
  "NORM.S.DIST": blankPlaces(1, true),
  "POISSON.DIST": blankPlaces(2, true),
  "T.DIST": blankPlaces(2, true),
  "T.DIST.2T": blankPlaces(2),
  "T.DIST.RT": blankPlaces(2),
  "T.INV": blankPlaces(2),
  "T.INV.2T": blankPlaces(2),
  TEXTJOIN: { 1: "TRUE" },
  MAKEARRAY: { 0: ONE, 1: ONE },
};

// Every place of a function stacking tables (VSTACK, HSTACK) is a table.
const EVERY_TABLE_PLACE = "every";

/** The table place of each array function: written empty, it is one blank element, as LET binds a value
 *  written empty and MAP reads its array written empty, so `=VSTACK(1,,2)` reads its middle as a blank
 *  rather than as "". No recording shows Excel's answer. */
const EMPTY_TABLE_PLACES: Readonly<Record<string, number | typeof EVERY_TABLE_PLACE>> = {
  VSTACK: EVERY_TABLE_PLACE,
  HSTACK: EVERY_TABLE_PLACE,
  ...Object.fromEntries(
    [
      "SORT",
      "SORTBY",
      "INDEX",
      "TOCOL",
      "TOROW",
      "WRAPROWS",
      "WRAPCOLS",
      "TAKE",
      "DROP",
      "EXPAND",
      "CHOOSEROWS",
      "CHOOSECOLS",
      "UNIQUE",
      "FILTER",
      "ARRAY_CONSTRAIN",
    ].map((name) => [name, 0]),
  ),
};

/** Whether `place` of the function named `name` is a table place of an array function. */
const isTablePlace = (name: string, place: number): boolean => {
  const places = EMPTY_TABLE_PLACES[name];
  return places === EVERY_TABLE_PLACE || places === place;
};

/** The arguments as written, each empty one in a place listed for the function named `name` replaced
 *  by the value that place reads it as, and in a table place by the blank element. */
export const emptyArgumentsAsRead = (name: string, args: readonly string[]): string[] => {
  const readings = EMPTY_PLACE_READINGS[name] ?? {};
  return args.map((arg, index) => {
    if (arg.trim() !== "") return arg;
    return readings[index] ?? (isTablePlace(name, index) ? (emptyValueText(arg) ?? arg) : arg);
  });
};
