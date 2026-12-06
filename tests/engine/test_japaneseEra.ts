// The Japanese era (`g`, `e`, `r`) and weekday (`aaa`) date codes, as Excel ja-JP writes them.
// Expected answers are Excel's, as formulon recorded them (tests/engine/fixtures/japanese-era-codes-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { eraName, eraYear, japaneseWeekday } from "../../src/engine/japaneseEra.ts";
import { parseDatePattern, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import { civilFromSerial, serialFromCivil, weekdayOfSerial } from "../../src/engine/serialCalendar.ts";
import { refusesFormatCode } from "../../src/engine/formatCodeRefusal.ts";
import { cellFormatCode } from "../../src/engine/cellFormatCode.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./textCellRead.ts";

const text = (serial: number, code: string): string | null => {
  const tokens = parseDatePattern(code);
  return tokens && renderDatePattern(serial, tokens);
};

// Each era's first day, with the name, initial and the day before's era.
const ERA_STARTS = [
  { year: 1912, month: 7, day: 30, name: "大正", initial: "T", before: "明治" },
  { year: 1926, month: 12, day: 25, name: "昭和", initial: "S", before: "大正" },
  { year: 1989, month: 1, day: 8, name: "平成", initial: "H", before: "昭和" },
  { year: 2019, month: 5, day: 1, name: "令和", initial: "R", before: "平成" },
];

describe("japaneseEra", () => {
  it("names the era at each width: initial, first kanji, full name", () => {
    const day = { year: 2024, month: 4, day: 1 };
    assert.deepEqual(
      [1, 2, 3, 4].map((width) => eraName(day, width)),
      ["R", "令", "令和", "令和"],
    );
  });

  it("starts each era on its first day, and the day before is the era before", () => {
    ERA_STARTS.forEach(({ year, month, day, name, initial, before }) => {
      assert.equal(eraName({ year, month, day }, 3), name);
      assert.equal(eraName({ year, month, day }, 1), initial);
      assert.equal(eraYear({ year, month, day }, 1), "1");
      assert.equal(eraName(civilFromSerial(serialFromCivil(year, month, day) - 1), 3), before);
    });
  });

  it("counts Excel's first days in Meiji 33, serial 0 and the phantom 1900-02-29 included", () => {
    [0, 1, 60].forEach((serial) => assert.equal(text(serial, "gggee"), "明治33", String(serial)));
    assert.equal(text(0, "ggge年m月d日"), "明治33年1月0日");
  });

  it("pads the era year from ee on, and writes it bare under e", () => {
    const day = { year: 2024, month: 1, day: 1 };
    assert.deepEqual(
      [1, 2, 3].map((width) => eraYear(day, width)),
      ["6", "06", "06"],
    );
    assert.equal(eraYear({ year: 1988, month: 1, day: 1 }, 1), "63");
  });

  it("writes the weekday as a kanji under aaa and in full from aaaa on", () => {
    assert.equal(japaneseWeekday(1, 3), "月");
    assert.equal(japaneseWeekday(0, 4), "日曜日");
    assert.equal(japaneseWeekday(6, 5), "土曜日");
  });
});

describe("the date reader with era and weekday codes", () => {
  it("reads r as ee and rr as the full era name then ee", () => {
    const serial = serialFromCivil(2024, 3, 5);
    assert.equal(text(serial, "r"), "06");
    assert.equal(text(serial, "rr"), "令和06");
    assert.equal(text(serial, "RR"), "令和06");
  });

  it("reads the codes in any case beside the other date parts", () => {
    const serial = serialFromCivil(2024, 4, 1);
    assert.equal(text(serial, "yyyy/m/d (aaa)"), "2024/4/1 (月)");
    assert.equal(text(serial, "GGGE年M月D日 AAAA"), "令和6年4月1日 月曜日");
  });

  it("keeps a and aa as text, and G/標準 as General", () => {
    assert.equal(text(serialFromCivil(2024, 4, 1), "d aa"), "1 aa");
    assert.equal(parseDatePattern("G/標準"), null);
    assert.equal(parseDatePattern("[DBNum1]G/標準"), null);
  });

  it("reads G before other General words as the era, so TEXT refuses them only where no date reading takes them", () => {
    assert.equal(text(1234.5, "G/표준"), "M/표준");
    assert.equal(refusesFormatCode("G/표준"), false);
    assert.equal(refusesFormatCode("G/通用格式"), false);
    assert.equal(refusesFormatCode("Standard"), true);
    assert.equal(refusesFormatCode("[DBNum1]G/표준"), false);
    assert.equal(refusesFormatCode("G/표준0"), true);
  });

  it('counts an era or weekday code as a date in CELL("format")', () => {
    assert.equal(cellFormatCode("ggge年m月d日"), cellFormatCode("yyyy年m月d日"));
    assert.equal(cellFormatCode("e"), cellFormatCode("yyyy"));
    assert.equal(cellFormatCode("aaaa"), cellFormatCode("dddd"));
  });
});

const GENERATED_SERIALS = 4000;
const GENERATOR_SEED = 759;

describe("era and weekday codes over generated serials", () => {
  const random = seededRandom(GENERATOR_SEED);
  const serials = Array.from({ length: GENERATED_SERIALS }, () => Math.floor(random() * (LAST_SERIAL + 1)));

  it("agrees with itself across widths and with the weekday", () => {
    serials.forEach((serial) => {
      const [initial, kanji, name, year, weekday, fullWeekday] = (text(serial, "g|gg|ggg|e|aaa|aaaa") ?? "").split("|");
      assert.equal(name?.charAt(0), kanji, String(serial));
      assert.ok(Number(year) >= 1, String(serial));
      assert.equal(`${weekday}曜日`, fullWeekday, String(serial));
      assert.equal(japaneseWeekday(weekdayOfSerial(serial), 3), weekday, String(serial));
      assert.equal(eraName(civilFromSerial(serial), 1), initial, String(serial));
    });
  });

  it("moves the era year with the Gregorian year inside an era", () => {
    serials.forEach((serial) => {
      const [name, year] = (text(serial, "ggg|e") ?? "").split("|");
      const sameEraNewYear = text(serialFromCivil(civilFromSerial(serial).year + 1, 1, 1), "ggg|e");
      if (sameEraNewYear?.startsWith(`${name}|`)) assert.equal(sameEraNewYear, `${name}|${Number(year) + 1}`, String(serial));
    });
  });
});

describe("era and weekday codes against Excel's recorded answers", () => {
  recordedCases("japanese-era-codes-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
