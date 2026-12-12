/**
 * UNICODE.NORMALIZE, HIRAGANA and KATAKANA: Unicode normalization and kana conversion, which Excel and
 * Google Sheets do not have. The rules live in unicode-normalize-math.ts and kana-conversion-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { VALUE_ERROR } from "../spreadsheet-errors";
import { toHiragana, toKatakana } from "./kana-conversion-math";
import { normalizationFormOf, normalizedText } from "./unicode-normalize-math";
import { textArg } from "./text";

const CATEGORY = "Text";

// UNICODE.NORMALIZE(text, form): an unknown form is #VALUE!.
const normalizeHandler: FunctionHandler = (args, context) => {
  const text = textArg(context, args, 0);
  const form = normalizationFormOf(textArg(context, args, 1));
  return form === null ? VALUE_ERROR : normalizedText(text, form);
};

const kanaHandler =
  (convert: (text: string) => string): FunctionHandler =>
  (args, context) =>
    convert(textArg(context, args, 0));

[
  {
    name: "UNICODE.NORMALIZE",
    handler: normalizeHandler,
    minArgs: 2,
    maxArgs: 2,
    description: 'The text in a Unicode normalization form, "NFC", "NFD", "NFKC" or "NFKD", as Python\'s unicodedata.normalize (not an Excel function)',
    examples: ['UNICODE.NORMALIZE(A2, "NFKC")'],
  },
  {
    name: "HIRAGANA",
    handler: kanaHandler(toHiragana),
    minArgs: 1,
    maxArgs: 1,
    description: "Full-width katakana changed to hiragana, as jaconv.kata2hira; half-width katakana is kept (not an Excel function)",
    examples: ["HIRAGANA(A2)", 'HIRAGANA(UNICODE.NORMALIZE(A2, "NFKC"))'],
  },
  {
    name: "KATAKANA",
    handler: kanaHandler(toKatakana),
    minArgs: 1,
    maxArgs: 1,
    description: "Hiragana changed to full-width katakana, as jaconv.hira2kata (not an Excel function)",
    examples: ["KATAKANA(A2)"],
  },
].forEach((entry) => functionRegistry.register({ ...entry, category: CATEGORY }));
