/**
 * ISDATE, ISEMAIL and ISURL, from Google Sheets (https://support.google.com/docs/answer/9061381,
 * /3256503, /3256501). The rules live in sheets-information-math.ts; anything but text (or, for
 * ISDATE, a number shown as a date) is FALSE, an error included, as Google's IS functions answer.
 */

import { functionRegistry, requiredArg, type FunctionDefinition, type FunctionHandler } from "../registry";
import { caughtValue } from "./information";
import { shownFormat } from "./conversion";
import { formatShowsDay, isDateText, isEmailText, isUrlText } from "./sheets-information-math";

const CATEGORY = "Information";

const isDateHandler: FunctionHandler = (args, context) => {
  const arg = requiredArg(context, args, 0).trim();
  const value = caughtValue(arg, context);
  if (typeof value === "string") return isDateText(value, { preferDDMMYYYY: context.preferDDMMYYYY ?? false, currentYear: new Date().getFullYear() });
  if (typeof value !== "number") return false;
  const format = shownFormat(value, arg, context);
  return format !== null && formatShowsDay(format, value);
};

const textTest =
  (test: (text: string) => boolean): FunctionHandler =>
  (args, context) => {
    const value = caughtValue(requiredArg(context, args, 0).trim(), context);
    return typeof value === "string" && test(value);
  };

const describe = (name: string, handler: FunctionHandler, description: string, example: string): FunctionDefinition => ({
  name,
  handler,
  minArgs: 1,
  maxArgs: 1,
  description,
  examples: [example],
  category: CATEGORY,
});

[
  describe("ISDATE", isDateHandler, "Returns TRUE if the value is a date: date text, or a number shown as a date (Google Sheets)", 'ISDATE("July 20 1969")'),
  describe(
    "ISEMAIL",
    textTest(isEmailText),
    "Returns TRUE if the value is text in a common email address format (Google Sheets)",
    'ISEMAIL("noreply@google.com")',
  ),
  describe("ISURL", textTest(isUrlText), "Returns TRUE if the value is text that is a web address (Google Sheets)", 'ISURL("http://www.google.com")'),
].forEach((definition) => functionRegistry.register(definition));
