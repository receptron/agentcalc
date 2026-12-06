// Excel's Analysis ToolPak functions (once an add-in) answer #N/A for an argument written empty,
// `=EDATE(1,)` or `=COMPLEX(,1)`, where a built-in function reads it as a blank. Which places refuse
// one is data: a function's required places, or as many leading places as it names here.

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
const MATH_FUNCTIONS = ["MROUND", "RANDBETWEEN", "SERIESSUM", "QUOTIENT", "GCD", "LCM", "MULTINOMIAL"];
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

/** The place of the first argument written empty that the function named `name` refuses, given the
 *  arguments as written and how many it requires; undefined when it refuses none. */
export const refusedEmptyArgument = (name: string, args: readonly string[], requiredCount: number): number | undefined => {
  if (!TOOLPAK_FUNCTIONS.has(name)) return undefined;
  const refusing = REFUSING_PLACES[name] ?? requiredCount;
  const leftOut = LEFT_OUT_PLACES[name] ?? [];
  const place = args.findIndex((arg, index) => index < refusing && !leftOut.includes(index) && arg.trim() === "");
  return place === -1 ? undefined : place;
};
