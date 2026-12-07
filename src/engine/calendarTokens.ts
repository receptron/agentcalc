/**
 * A date code's tokens rewritten for the calendar its locale tag picks (tagCalendar.ts): the Gregorian
 * year for `e` and nothing for `g` outside the Japanese era, the era year for `y` under the Japanese
 * calendar, the Tangun and Buddhist years, and the gannen tag's `元`. Pure: tokens in, tokens out.
 */

import type { DateToken } from "./textDateFormat";
import type { YearReading } from "./tagCalendar";

type Rewrite = (token: DateToken) => DateToken;

const FULL_YEAR = 4;
const ERA_YEAR_PADDED = 2;
const NOTHING: DateToken = { kind: "literal", text: "" };

const keep: Rewrite = (token) => token;

/** `e` and `r` the four-digit Gregorian year, `g` nothing. */
const gregorian: Rewrite = (token) => {
  if (token.kind === "era") return NOTHING;
  return token.kind === "eraYear" ? { kind: "year", width: FULL_YEAR } : token;
};

/** `y` read as `kind` at its width, any other code as under the Gregorian reading. */
const yearAs =
  (kind: "tangunYear" | "thaiYear"): Rewrite =>
  (token) =>
    token.kind === "year" ? { kind, width: token.width } : gregorian(token);

const REWRITES: Record<YearReading, Rewrite> = {
  host: keep,
  gregorian,
  japaneseEra: (token) => (token.kind === "year" ? { kind: "eraYear", width: ERA_YEAR_PADDED } : token),
  taiwan: (token) => (token.kind === "year" ? { kind: "year", width: FULL_YEAR } : gregorian(token)),
  tangun: yearAs("tangunYear"),
  thai: yearAs("thaiYear"),
};

/** `tokens` as the calendar `years` writes them. */
export const tokensUnderCalendar = (tokens: readonly DateToken[], years: YearReading): DateToken[] => tokens.map(REWRITES[years]);

/** An era year right after an era name (`ggge`, `rr`) read as the gannen year, `元` for the first. */
export const tokensWithGannen = (tokens: readonly DateToken[]): DateToken[] =>
  tokens.map((token, index) => (token.kind === "eraYear" && tokens[index - 1]?.kind === "era" ? { kind: "gannenEraYear", width: token.width } : token));
