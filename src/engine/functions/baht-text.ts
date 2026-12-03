/**
 * BAHTTEXT: a number written in Thai as baht and satang. The rule lives in bahtText.ts.
 */

import { bahtText } from "../bahtText";
import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { numberArg } from "./distribution-args";

const bahtTextHandler: FunctionHandler = (args, context) => {
  const number = numberArg(args, context, 0);
  return isSpreadsheetErrorValue(number) ? number : bahtText(number);
};

functionRegistry.register({
  name: "BAHTTEXT",
  handler: bahtTextHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns a number as Thai text in baht and satang",
  examples: ["BAHTTEXT(1234)", "BAHTTEXT(-100.5)"],
  category: "Text",
});
