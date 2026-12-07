// The tokens a date format code reads into, apart from textDateFormat.ts so the calendar rewrites can name them.

export type PartKind =
  | "year"
  | "buddhistYear"
  | "taggedBuddhistYear"
  | "tangunYear"
  | "thaiYear"
  | "era"
  | "eraYear"
  | "gannenEraYear"
  | "japaneseWeekday"
  | "month"
  | "day"
  | "hour"
  | "minute"
  | "second";

export type ElapsedUnit = "hour" | "minute" | "second";

export type DateToken =
  | { kind: PartKind; width: number }
  | { kind: "elapsed"; unit: ElapsedUnit; width: number }
  | { kind: "meridiem"; am: string; pm: string; /** `AM/PM`, which a locale tag writes in its language. */ isWord: boolean }
  | { kind: "fraction"; digits: number }
  | { kind: "literal"; text: string };
