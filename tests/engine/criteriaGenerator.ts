// Generated cells and criteria for the COUNTIF family: texts that differ only in case (ASCII and
// otherwise, the Kelvin sign and long s among them), Japanese text in its scripts and widths, the
// compatibility forms and ignorable characters Excel folds away, numbers and
// the texts that read as them, wildcards and their escape, and every operator a criteria can open with.

import { pick, type Random } from "./seededRandom.ts";

const TEXTS = [
  "apple",
  "Apple",
  "APPLE",
  "banana",
  "straße",
  "STRASSE",
  "ẞ",
  "K",
  "k",
  "K",
  "ſ",
  "s",
  "S",
  "Σ",
  "σ",
  "ς",
  "İ",
  "i",
  "りんご",
  "リンゴ",
  "ﾘﾝｺﾞ",
  "あ",
  "ぁ",
  "ｶﾞ",
  "ガ",
  "かー",
  "かあ",
  "①",
  "1",
  "²",
  "ĳ",
  "ij",
  "a\u0001",
  "a\u200bb",
  "ab",
  "東京",
  "東京都",
  "ｱ",
  "ア",
  "Ａ",
  "ａ",
  "a*b",
  "a?",
  "~",
  "x~*",
  "",
  " ",
  "TRUE",
  "#N/A",
];

const NUMERIC_TEXTS = ["5", "5.0", " 5", "1,200", "5%", "$5", "-0", "1e1", "2024-01-10", "01/02/2024", ".5"];

const NUMBERS = [5, 0, -0, 1200, 0.05, 10, -3, 45306, 1.5];

/** One cell a stored range can hold: a text or a number. */
export const storedCell = (random: Random): string | number =>
  pick(random, [() => pick(random, TEXTS), () => pick(random, NUMERIC_TEXTS), () => pick(random, NUMBERS)])();

const OPERATORS = ["", "", "", "=", "==", "<>", "!=", ">", ">=", "<", "<=", "=<"];
const BARE_SHARE = 0.1;

/** A criteria as a COUNTIF argument evaluates to: an operator, maybe, before a text or number. */
export const criteriaText = (random: Random): string => {
  const operand = String(storedCell(random));
  const bare = pick(random, ["=", "<>", "", "*", "?*", "~*", "a~?"]);
  return random() < BARE_SHARE ? bare : `${pick(random, OPERATORS)}${operand}`;
};
