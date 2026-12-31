// DATEPARSE (#1233): a date read with the format code TEXT writes it with, as strptime reads the
// directive each code stands for. The issue's examples, the codes read and refused, the rules kept
// from Excel, the formula entry, and a generated round trip through TEXT's renderer.
// Rerun with DATE_PARSE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compileDatePattern, readWithPattern } from "../../src/engine/datePatternReading.ts";
import { parseDatePattern, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { pinRecordingClock, RECORDING_YEAR } from "./recordingClock.ts";

const SECONDS_PER_DAY = 86_400;
const MARCH_5_2024 = 45_356;
const CURRENT_YEAR = 2031;
const JULY_5_2031 = 48_034;
const ROUND_TRIPS = 2000;
const LAST_SERIAL = 2_958_465;

const read = (text: string, code: string, currentYear = CURRENT_YEAR): number | null => {
  const reader = compileDatePattern(code);
  return reader === null ? null : readWithPattern(reader, text, currentYear);
};

const time = (hours: number, minutes: number, seconds = 0): number => (hours * 3600 + minutes * 60 + seconds) / SECONDS_PER_DAY;

describe("DATEPARSE's reading", () => {
  it("reads the layouts DATEVALUE refuses", () => {
    [
      ["5.3.2024", "d.m.yyyy"],
      ["05.03.2024", "dd.mm.yyyy"],
      ["20240305", "yyyymmdd"],
      ["2024-3-5", "yyyy-mm-dd"],
      ["05/03/24", "dd/mm/yy"],
      ["5 MAR 2024", "d mmm yyyy"],
      ["march 5, 2024", "mmmm d, yyyy"],
      ["Tuesday, 5 March 2024", "dddd, d mmmm yyyy"],
      ["2024年3月5日", "yyyy年m月d日"],
      ["2024-03-05", 'yyyy"-"mm\\-dd'],
    ].forEach(([text = "", code = ""]) => assert.equal(read(text, code), MARCH_5_2024, `${text} ${code}`));
  });

  it("reads a time on the 24-hour clock, or the 12-hour one beside a meridiem, and a fraction of a second", () => {
    assert.equal(read("2024-03-05 13:45", "yyyy-mm-dd hh:mm"), MARCH_5_2024 + time(13, 45));
    assert.equal(read("20240305T134530", 'yyyymmdd"T"hhmmss'), MARCH_5_2024 + time(13, 45, 30));
    assert.equal(read("3/5/2024 1:45 pm", "m/d/yyyy h:mm AM/PM"), MARCH_5_2024 + time(13, 45));
    assert.equal(read("3/5/2024 12:05 AM", "m/d/yyyy h:mm AM/PM"), MARCH_5_2024 + time(0, 5));
    assert.equal(read("3/5/2024 12:05 PM", "m/d/yyyy h:mm AM/PM"), MARCH_5_2024 + time(12, 5));
    assert.equal(read("3/5/2024 9:05 p", "m/d/yyyy h:mm A/P"), MARCH_5_2024 + time(21, 5));
    assert.equal(read("3/5/2024 下午 1:05", "m/d/yyyy 上午/下午 h:mm"), MARCH_5_2024 + time(13, 5));
    assert.equal(read("13:45:30.25", "hh:mm:ss.00"), time(13, 45, 30.25));
    assert.equal(read("13:45:30.123456", "hh:mm:ss.000"), time(13, 45, 30.123456));
    assert.equal(read("Monday 13:45", "dddd hh:mm"), time(13, 45));
    assert.equal(read("mon", "ddd"), 0);
    assert.equal(read("PM", "AM/PM"), 0);
    assert.equal(read("2024-03-05 PM", "yyyy-mm-dd AM/PM"), MARCH_5_2024);
  });

  it("reads a two-digit year in Excel's window, fills a year left out with the current one, and a month or day with the first", () => {
    assert.equal(read("01.01.29", "dd.mm.yy"), read("01.01.2029", "dd.mm.yyyy"));
    assert.equal(read("01.01.30", "dd.mm.yy"), read("01.01.1930", "dd.mm.yyyy"));
    assert.equal(read("5 Jul", "d mmm"), JULY_5_2031);
    assert.equal(read("March 2024", "mmmm yyyy"), MARCH_5_2024 - 4);
    assert.equal(read("2024", "yyyy"), read("1.1.2024", "d.m.yyyy"));
    assert.equal(read("29.02.1900", "dd.mm.yyyy"), 60);
    assert.equal(read("01.01.1900", "dd.mm.yyyy"), 1);
    assert.equal(read("31.12.9999", "dd.mm.yyyy"), LAST_SERIAL);
  });

  it("refuses text that does not match the whole format, or names no such moment", () => {
    [
      ["5.3.2024 ", "d.m.yyyy"],
      ["x5.3.2024", "d.m.yyyy"],
      ["  5.3.2024", "d.m.yyyy"],
      ["5-3-2024", "d.m.yyyy"],
      ["31.02.2024", "dd.mm.yyyy"],
      ["29.02.2023", "dd.mm.yyyy"],
      ["13.13.2024", "dd.mm.yyyy"],
      ["5.3.24", "d.m.yyyy"],
      ["5.3.02024", "d.m.yyyy"],
      ["31.12.1899", "dd.mm.yyyy"],
      ["24:00", "hh:mm"],
      ["12:60", "hh:mm"],
      ["12:00:60", "hh:mm:ss"],
      ["13:00 PM", "h:mm AM/PM"],
      ["Sept 5 2024", "mmm d yyyy"],
      ["12:00:00.1234567", "hh:mm:ss.0"],
      ["", "d.m.yyyy"],
      ["٢٠٢٤", "yyyy"],
      ["２０２４", "yyyy"],
    ].forEach(([text = "", code = ""]) => assert.equal(read(text, code), null, `${text} ${code}`));
  });

  it("refuses a code with no date or time part, a part DATEPARSE does not read, or a part written twice", () => {
    ["", "0.00", "General", "@", "ggge", "[h]:mm", "bbbb", "mmmmm yyyy", "yyyy yyyy", "d.m.yyyy d", "m mmmm yyyy", "mmm d yyyy mm", "[$-409]d.m.yyyy"].forEach(
      (code) => assert.equal(compileDatePattern(code), null, code),
    );
  });

  it("matches text and names in any case, and a space in the code with one or more", () => {
    assert.equal(read("5 MARCH  2024", "D MMMM YYYY"), MARCH_5_2024);
    assert.equal(read("05X03X2024", 'dd"x"mm"x"yyyy'), MARCH_5_2024);
    // strptime's %d, %H and %I take a day or an hour padded with one space.
    assert.equal(read(" 5.3.2024", "d.m.yyyy"), MARCH_5_2024);
  });
});

describe("DATEPARSE as a formula", () => {
  it("answers the serial, shown as a date; #VALUE! where the reading fails; errors pass through", () => {
    expectAll([
      ['=DATEPARSE("5.3.2024", "d.m.yyyy")', "03/05/2024"],
      ['=0+DATEPARSE("20240305", "yyyymmdd")', MARCH_5_2024],
      ['=0+DATEPARSE(20240305, "yyyymmdd")', MARCH_5_2024],
      ['=DATEPARSE("5.3.2024", "yyyymmdd")', "#VALUE!"],
      ['=DATEPARSE("5.3.2024", "0.00")', "#VALUE!"],
      ['=DATEPARSE(TRUE, "yyyy")', "#VALUE!"],
      ['=DATEPARSE(1/0, "yyyy")', "#DIV/0!"],
      ['=DATEPARSE("2024", NA())', "#N/A"],
      ['=TEXT(DATEPARSE("13:45", "hh:mm"), "h:mm")', "13:45"],
      ['=ROWS(DATEPARSE({"1.1.2024";"2.1.2024";"x"}, "d.m.yyyy"))', 3],
      ['=INDEX(DATEPARSE({"1.1.2024";"x"}, "d.m.yyyy"), 2)', "#VALUE!"],
    ]);
  });

  describe("under the recording clock", () => {
    pinRecordingClock();

    it("reads a year left out as this year", () => {
      assert.equal(formulaValue('=YEAR(DATEPARSE("5 Jul", "d mmm"))'), RECORDING_YEAR);
    });
  });
});

const ROUND_TRIP_DATES = ["yyyy-mm-dd", "dd.mm.yyyy", "m/d/yyyy", "yyyymmdd", "d mmm yyyy", "dddd, mmmm d, yyyy", "yyyy年m月d日"];
const ROUND_TRIP_TIMES = [" hh:mm:ss", " h:mm:ss AM/PM", '"T"hhmmss', " h:mm:ss a/p"];

describe("DATEPARSE(TEXT(d, f), f) is d", () => {
  it("over generated moments and codes", () => {
    const seed = Number(process.env["DATE_PARSE_SEED"] ?? Date.now() % 1_000_000);
    const random = seededRandom(seed);
    const failures = Array.from({ length: ROUND_TRIPS }, () => {
      const code = pick(random, ROUND_TRIP_DATES) + pick(random, ROUND_TRIP_TIMES);
      const serial = Math.floor(random() * LAST_SERIAL) + 1 + Math.floor(random() * SECONDS_PER_DAY) / SECONDS_PER_DAY;
      const text = renderDatePattern(serial, parseDatePattern(code) ?? []);
      const answer = read(text, code);
      return answer !== null && Math.abs(answer - serial) < 1e-9 ? null : { code, serial, text, answer };
    }).filter((failure) => failure !== null);
    assert.deepEqual(failures.slice(0, 3), [], `DATE_PARSE_SEED=${seed}`);
  });
});
