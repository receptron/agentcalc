// The calendar a locale tag picks (`[$-30411]` the Japanese era, `[$-7041E]` Thai years), the tag
// spellings TEXT refuses, and the gannen first year. Expected answers are Mac Excel ja-JP's, as formulon
// recorded them (tests/engine/fixtures/lcid-calendars-excel.json). The generated part checks each
// calendar's years against the untagged codes they equal, and that a malformed tag is refused where
// its well-formed spelling is not. Rerun with TAG_CALENDAR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calendarNamesOf, tagCalendarOf, writesGannen } from "../../src/engine/tagCalendar.ts";
import { holdsLocaleTag, isWellFormedCurrencyBracket } from "../../src/engine/localeTagSpelling.ts";
import { tokensUnderCalendar, tokensWithGannen } from "../../src/engine/calendarTokens.ts";
import { gannenEraYear } from "../../src/engine/japaneseEra.ts";
import { parseDateFormat, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import type { DateToken } from "../../src/engine/dateToken.ts";
import { refusesFormatCode } from "../../src/engine/formatCodeRefusal.ts";
import { serialMoment } from "../../src/engine/serialCalendar.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const REFUSED = "#VALUE!";

/** TEXT of a date code, as the TEXT function writes one (`#VALUE!` for a refused code). */
function textOf(serial: number, code: string): string {
  if (refusesFormatCode(code)) return REFUSED;
  const date = parseDateFormat(code, serial);
  return date === null ? "" : renderDatePattern(date.serial, date.tokens, date.numerals, date.names);
}

describe("the calendar a locale tag picks", () => {
  it("keeps the host's Japanese era without a tag, under Japanese, a locale with no region, or an unknown language", () => {
    ["yyyy", "[$-]e", "[$-411]e", "[$-0]e", "[$-1]e", "[$-11]e", "[$-ZZZ]e", "[$-JA-jp]e", "[$-ja-JP,103]e", "[$-D000000]e", '"[$-409]"e'].forEach((code) =>
      assert.deepEqual(tagCalendarOf(code), { years: "host", names: "tag" }, code),
    );
  });

  it("writes Gregorian years under any other covered locale, and reads the calendar byte", () => {
    ["[$-409]e", "[$-40c]e", "[$-0040C]e", "[$-th-TH,107]e", "[$-en-US]e", "[$-de]e", "[$-10411]e"].forEach((code) =>
      assert.deepEqual(tagCalendarOf(code), { years: "gregorian", names: "tag" }, code),
    );
    assert.deepEqual(tagCalendarOf("[$-20411]e"), { years: "gregorian", names: "english" });
    assert.deepEqual(tagCalendarOf("[$-30409]e"), { years: "japaneseEra", names: "tag" });
    assert.deepEqual(tagCalendarOf("[$-40404]e"), { years: "taiwan", names: "taiwan" });
    assert.deepEqual(tagCalendarOf("[$-50412]e"), { years: "tangun", names: "host" });
    assert.deepEqual(tagCalendarOf("[$-7041E]e"), { years: "thai", names: "tag" });
    assert.deepEqual(tagCalendarOf("[$-D0409]e"), { years: "gregorian", names: "host" });
  });

  it("writes names by the calendar, AM/PM in the tag language's markers", () => {
    assert.equal(calendarNamesOf("[$-409]mmmm"), null);
    assert.equal(calendarNamesOf("[$-50412]mmmm")?.monthsFull[2], "3月");
    assert.deepEqual(calendarNamesOf("[$-50412]mmmm")?.meridiem, ["오전", "오후"]);
    assert.deepEqual(calendarNamesOf("[$-D0409]mmmm")?.meridiem, ["AM", "PM"]);
    assert.equal(calendarNamesOf("[$-20411]mmmm")?.monthsFull[2], "March");
    assert.deepEqual(calendarNamesOf("[$-20411]mmmm")?.meridiem, ["午前", "午後"]);
    assert.equal(calendarNamesOf("[$-40404]mmmm")?.monthsFull[2], "三月");
    assert.deepEqual(calendarNamesOf("[$-40404]mmmm")?.meridiem, ["上午", "下午"]);
    assert.deepEqual(calendarNamesOf("[$-40409]mmmm")?.meridiem, ["AM", "PM"]);
  });

  it("asks for gannen only under an x-gannen tag outside quoted text", () => {
    assert.equal(writesGannen("[$-ja-JP-x-gannen]ggge"), true);
    assert.equal(writesGannen("[$-x-gannen]ggge"), true);
    ["ggge", "[$-411]ggge", '"[$-ja-JP-x-gannen]"ggge', "[$-ja-JP-x-gannenx]ggge"].forEach((code) => assert.equal(writesGannen(code), false, code));
  });
});

describe("calendar tokens", () => {
  const era: DateToken = { kind: "era", width: 3 };
  const eraYear: DateToken = { kind: "eraYear", width: 1 };
  const year: DateToken = { kind: "year", width: 2 };

  it("rewrites the year and era codes per calendar and leaves the host's alone", () => {
    assert.deepEqual(tokensUnderCalendar([era, eraYear, year], "host"), [era, eraYear, year]);
    assert.deepEqual(tokensUnderCalendar([era, eraYear, year], "gregorian"), [{ kind: "literal", text: "" }, { kind: "year", width: 4 }, year]);
    assert.deepEqual(tokensUnderCalendar([year], "japaneseEra"), [{ kind: "eraYear", width: 2 }]);
    assert.deepEqual(tokensUnderCalendar([year], "taiwan"), [{ kind: "year", width: 4 }]);
    assert.deepEqual(tokensUnderCalendar([year, eraYear], "tangun"), [
      { kind: "tangunYear", width: 2 },
      { kind: "year", width: 4 },
    ]);
    assert.deepEqual(tokensUnderCalendar([year], "thai"), [{ kind: "thaiYear", width: 2 }]);
    assert.deepEqual(tokensUnderCalendar([], "thai"), []);
  });

  it("reads gannen only for an era year right after an era name", () => {
    assert.deepEqual(tokensWithGannen([era, eraYear]), [era, { kind: "gannenEraYear", width: 1 }]);
    assert.deepEqual(tokensWithGannen([eraYear, era]), [eraYear, era]);
    assert.deepEqual(tokensWithGannen([era, { kind: "literal", text: " " }, eraYear]), [era, { kind: "literal", text: " " }, eraYear]);
    assert.deepEqual(tokensWithGannen([]), []);
  });

  it("writes 元 for an era's first year only", () => {
    assert.equal(gannenEraYear(serialMoment(43586), 1), "元");
    assert.equal(gannenEraYear(serialMoment(43585), 2), "31");
    assert.equal(gannenEraYear(serialMoment(43952), 2), "02");
  });
});

describe("locale tag spellings", () => {
  it("accepts a currency alone, an empty tag, and subtags with a numbered suffix", () => {
    ["$", "$€", "$-", "$-411", "$€-407", "$-0040C", "$-ja-JP-x-gannen", "$-th-TH,107", "$-x-sysdate", "$-x-systime", "$-ZZZ"].forEach((content) =>
      assert.equal(isWellFormedCurrencyBracket(content), true, content),
    );
  });

  it("refuses a stray mark, a non-ASCII subtag, an empty suffix and a system tag after a language", () => {
    ["$--411", "$-€-407", "$-ja-JP,", "$-ja-JP-x-sysdate", "$-ja-JP-x-systime", "$-ja--JP", "$-411-", "$-ja JP"].forEach((content) =>
      assert.equal(isWellFormedCurrencyBracket(content), false, content),
    );
  });

  it("counts a tag only in a $ bracket with a mark", () => {
    assert.equal(holdsLocaleTag("$-411"), true);
    assert.equal(holdsLocaleTag("$€-"), true);
    ["$€", "Red", "DBNum1", ">-5", ""].forEach((content) => assert.equal(holdsLocaleTag(content), false, content));
  });

  it("refuses two tags in one section, not one in each", () => {
    assert.equal(refusesFormatCode("[$-409][$-411]mmmm"), true);
    assert.equal(refusesFormatCode("[$€][$-411]mmmm"), false);
    assert.equal(refusesFormatCode("[$-409]mmmm;[$-411]mmmm"), false);
  });
});

describe("locale tag calendars against Excel's recorded answers", () => {
  recordedCases("lcid-calendars-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

const SEED = Number(process.env["TAG_CALENDAR_SEED"] ?? 957);
const CASES = 400;
const LAST_SERIAL = 2958465;
const TANGUN_OFFSET = 2333;
const LCIDS = [0x411, 0x409, 0x40c, 0x404, 0x412, 0x41e, 0x407, 0x804];
const GREGORIAN_CALENDARS = [1, 2, 6, 8, 9, 0xd];
const ERA_BOUNDARIES = [43586, 43585, 32516, 32515, 9856, 9855, 4595, 4594, 1, 60];

const hex = (value: number): string => value.toString(16).toUpperCase();
const tagOf = (calendar: number, lcid: number): string => `[$-${hex(calendar * 0x10000 + lcid)}]`;

describe(`generated calendars (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const serial = (): number => (random() < 0.3 ? pick(random, ERA_BOUNDARIES) : 1 + Math.floor(random() * LAST_SERIAL));
  const samples = Array.from({ length: CASES }, () => ({ day: serial(), lcid: pick(random, LCIDS), calendar: pick(random, GREGORIAN_CALENDARS) }));

  it("writes the Japanese calendar's era year for y, other calendars' own years, and the Gregorian year for e", () => {
    samples.forEach(({ day, lcid, calendar }) => {
      const year = textOf(day, "yyyy");
      assert.equal(textOf(day, `${tagOf(3, lcid)}yyyy|yy|e|g`), textOf(day, "ee|ee|e|g"), `${day} ${hex(lcid)}`);
      assert.equal(textOf(day, `${tagOf(7, lcid)}yyyy|yy|e|g`), `${textOf(day, "bbbb|bb")}|${year}|`, `${day} ${hex(lcid)}`);
      assert.equal(textOf(day, `${tagOf(5, lcid)}yyyy|e`), `${Number(year) + TANGUN_OFFSET}|${year}`, `${day} ${hex(lcid)}`);
      assert.equal(textOf(day, `${tagOf(4, lcid)}yy|e|g`), `${year}|${year}|`, `${day} ${hex(lcid)}`);
      assert.equal(textOf(day, `${tagOf(calendar, lcid)}e|r|rr|g|yy`), `${year}|${year}|${year}||${textOf(day, "yy")}`, `${day} ${hex(calendar)}`);
    });
  });

  it("leaves the host's codes alone under a tag that keeps its calendar, and every clock field under any tag", () => {
    samples.forEach(({ day, lcid, calendar }) => {
      ["[$-411]", "[$-]", "[$-0]", "[$-ZZZ]", "[$-ja-JP]"].forEach((tag) =>
        assert.equal(textOf(day, `${tag}e g r yyyy`), textOf(day, "e g r yyyy"), `${day} ${tag}`),
      );
      assert.equal(textOf(day + 0.55, `${tagOf(calendar, lcid)}d|mm|h|ss`), textOf(day + 0.55, "d|mm|h|ss"), `${day} ${hex(calendar)}`);
    });
  });

  it("refuses a malformed spelling of a tag it reads well-formed", () => {
    samples.forEach(({ lcid, calendar }) => {
      const tag = hex(calendar * 0x10000 + lcid);
      assert.notEqual(textOf(1, `[$-${tag}]e`), REFUSED, tag);
      [`[$--${tag}]e`, `[$-${tag},]e`, `[$-€-${tag}]e`, `[$-${tag}][$-${tag}]e`, `[$-${tag}-x-sysdate]e`].forEach((code) =>
        assert.equal(textOf(1, code), REFUSED, code),
      );
    });
  });
});
