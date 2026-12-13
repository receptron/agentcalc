// ISDATE, ISEMAIL and ISURL, from Google Sheets: Google's documented examples
// (https://support.google.com/docs/answer/9061381, /3256503, /3256501), the rule each states
// (sheets-information-math.ts) as tables both ways, and generated checks against references
// written independently here. Rerun with SHEETS_INFORMATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatShowsDay, isDateText, isEmailText, isUrlText } from "../../src/engine/functions/sheets-information-math.ts";
import { MONTH_NAMES_FULL, MONTH_NAMES_SHORT } from "../../src/engine/date-utils.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { formulaValuesOn } from "./formulaSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const YEAR = 2026;
const READING = { preferDDMMYYYY: false, currentYear: YEAR };

describe("ISDATE, ISEMAIL and ISURL", () => {
  it("answer Google's documented ISDATE examples", () => {
    expectAll([
      ['=ISDATE("July 20 1969")', true],
      ['=ISDATE("1969-20-07")', true],
      ['=ISDATE("July")', false],
      ['=ISDATE("Feb 30")', false],
    ]);
  });

  it("answer Google's sample calls: a full address, one without a scheme, and a bare domain", () => {
    expectAll([
      ['=ISEMAIL("noreply@google.com")', true],
      ['=ISEMAIL("johndoe@yourname.com")', true],
      ['=ISEMAIL("janesmith@yourname.xyz")', true],
      ['=ISURL("http://www.google.com")', true],
      ['=ISURL("www.google.com")', true],
      ['=ISURL("google.com")', true],
      ['=ISURL("www.abc.xyz")', true],
    ]);
  });

  it("anything but text is FALSE, an error included; ISDATE takes a number shown as a date", () => {
    expectAll([
      ["=ISEMAIL(1)", false],
      ["=ISURL(1.5)", false],
      ["=ISURL(TRUE)", false],
      ["=ISEMAIL(#N/A)", false],
      ["=ISDATE(1/0)", false],
      ["=ISDATE(TRUE)", false],
      ["=ISDATE(25404)", false],
      ["=ISDATE(DATE(1969,7,20))", true],
      ["=ISDATE(TODAY())", true],
      ["=ISDATE(TIME(12,0,0))", false],
      ['=ISDATE("")', false],
      ['=ISEMAIL(" a@b.co")', false],
      ['=ISURL("example.com ")', false],
    ]);
  });

  it("ISDATE reads a referenced number by the format it shows in", () => {
    const data = [[{ v: 45000, f: "yyyy-mm-dd" }], [{ v: 0.5, f: "h:mm" }], [{ v: 45000 }], [{ v: "01/15/2025" }], [{ v: "=DATE(2020,1,1)" }], [{ v: "x" }]];
    assert.deepEqual(
      formulaValuesOn({ name: "D", data }, ["=ISDATE(D!A1)", "=ISDATE(D!A2)", "=ISDATE(D!A3)", "=ISDATE(D!A4)", "=ISDATE(D!A5)", "=ISDATE(D!A6)"]),
      [true, false, false, true, true, false],
    );
  });

  it("apply to each cell of a range", () => {
    assert.deepEqual(spilledBeside("=ISEMAIL(A1:A3)", [["a@b.co"], [45000], ["x"]]), [[true], [false], [false]]);
    assert.deepEqual(spilledBeside("=ISURL(A1:A2)", [["https://a.io/x?y=1"], ["no url"]]), [[true], [false]]);
    assert.deepEqual(spilledBeside("=ISDATE(A1:A2)", [["2024-01-10"], ["soon"]]), [[true], [false]]);
  });
});

describe("the date-text rule", () => {
  it("takes the typed-cell reader's dates, year-day-month, a yearless named day and a following time", () => {
    [
      "2024-01-10",
      "2024/1/10",
      "1/15/2025",
      "15/1/2025",
      "10-Jan-2024",
      "Jan 10, 2024",
      "10 January 2024",
      "1969-20-07",
      "July 20",
      "20 Jul",
      "Sep. 3",
    ].forEach((text) => assert.equal(isDateText(text, READING), true, text));
    ["2024-01-10 12:00", "Jan 10, 2024 9:30 PM", " 2024-01-10 ", "July 20 1969 6 pm", "2024-01-10 6 PM", "July 20 6:30 am", "2024-01-10   18:00:05"].forEach(
      (text) => assert.equal(isDateText(text, READING), true, text),
    );
  });

  it("refuses a month alone, a day the month lacks, a time alone and other text", () => {
    [
      "July",
      "Feb 30",
      "Feb 29",
      "2024-13-13",
      "2023-02-29",
      "12:00",
      "",
      "2024-01-10 noon",
      "2024-01-10 6",
      "6 pm 2024-01-10",
      "Feb 30 6 pm",
      "July 20 Jan 1",
      "July 20 Jan 1 6 pm",
      "Jan 1 6 pm 2024-01-10",
      "2024-01-10 6 pm Jan 1",
      "July 20 Jan 2026",
      "2024-01-10 1-Jan",
      "2024-01-10 2024-01-11",
      "Smarch 3",
      "2024",
      "45000",
      "1/2/3/4",
    ].forEach((text) => assert.equal(isDateText(text, READING), false, text));
  });

  it("a yearless day is read in the year given", () => {
    assert.equal(isDateText("Feb 29", { preferDDMMYYYY: false, currentYear: 2028 }), true);
    assert.equal(isDateText("Feb 29", READING), false);
  });
});

describe("the date-text rule", () => {
  it("a number shows a day in a date format with a date part, not in a time-only or plain one", () => {
    assert.deepEqual(
      ["yyyy-mm-dd", "MM/DD/YYYY", "d-mmm", "m/d/yyyy h:mm", "h:mm", "[h]:mm:ss", "0.00", "General"].map((format) => formatShowsDay(format, 45000)),
      [true, true, true, true, false, false, false, false],
    );
  });

  it("a number on no date Excel has shows as ##### and so shows no day", () => {
    assert.deepEqual(
      [0, LAST_SERIAL, LAST_SERIAL + 1, -1, 1e9].map((value) => formatShowsDay("yyyy-mm-dd", value)),
      [true, true, false, false, false],
    );
  });
});

describe("the email and URL rules", () => {
  it("an email address: dot-separated atoms, @, and a domain with a letters-only last label", () => {
    ["a@b.co", "first.last+tag@sub.example.org", "x_y-z@a-b.c-d.museum", "o'brien@example.ie", "A@B.CO"].forEach((text) =>
      assert.equal(isEmailText(text), true, text),
    );
    [
      "a@b",
      "a@b.c",
      "a@b.c1",
      ".a@b.co",
      "a.@b.co",
      "a..b@c.co",
      "a b@c.co",
      "a@b@c.co",
      "a@-b.co",
      "a@b-.co",
      "@b.co",
      "a@",
      "a@.co",
      "a@b..co",
      `${"x".repeat(65)}@b.co`,
      `a@b.${"x".repeat(64)}`,
    ].forEach((text) => assert.equal(isEmailText(text), false, text));
  });

  it("a URL: a listed scheme or none, a domain (an IPv4 address after a scheme), then port, path, query, fragment", () => {
    [
      "http://www.google.com",
      "HTTPS://example.com:8080/a/b?c=d#e",
      "ftp://192.168.0.1/file",
      "gopher://gopher.floodgap.com",
      "telnet://example.org",
      "example.com/path",
      "mailto:someone@example.com",
      "news:comp.lang.javascript",
      "aim:goim?screenname=x",
    ].forEach((text) => assert.equal(isUrlText(text), true, text));
    [
      "google",
      "http://",
      "http://google",
      "foo://example.com",
      "192.168.0.1",
      "www.google.com/a b",
      "mailto:nobody",
      "example.c0m",
      "http://300.1.1.1",
      "news:",
      "",
    ].forEach((text) => assert.equal(isUrlText(text), false, text));
  });
});

const baseSeed = Number(process.env["SHEETS_INFORMATION_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 400;
const FIRST_YEAR = 1901;
const LAST_YEAR = 9999;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const EMAIL_ALPHABET = `${LETTERS}AZ09._-+@!#'%& `;
const MAX_LENGTH = 12;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

/** Whether year, month, day is a day of the Gregorian calendar, by JavaScript's own calendar. */
function isCalendarDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const randomText = (random: Random, alphabet: string): string =>
  Array.from({ length: between(random, 0, MAX_LENGTH) }, () => alphabet[Math.floor(random() * alphabet.length)] ?? "").join("");

const ATOM_CHARACTER = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]$/;
const LABEL_CHARACTER = /^[A-Za-z0-9-]$/;

/** The email rule restated as a scan, part by part. */
function referenceEmail(text: string): boolean {
  const parts = text.split("@");
  if (parts.length !== 2) return false;
  const [local = "", domain = ""] = parts;
  const atoms = local.split(".");
  const labels = domain.split(".");
  const top = labels.at(-1) ?? "";
  const atomsOk = atoms.every((atom) => atom.length > 0 && [...atom].every((character) => ATOM_CHARACTER.test(character)));
  const labelsOk = labels.every(
    (label) => label.length > 0 && !label.startsWith("-") && !label.endsWith("-") && [...label].every((c) => LABEL_CHARACTER.test(c)),
  );
  return atomsOk && labelsOk && labels.length >= 2 && top.length >= 2 && [...top].every((c) => LETTERS.includes(c.toLowerCase())) && local.length <= 64;
}

describe(`ISDATE, ISEMAIL and ISURL on generated text (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);

  it("a generated date in each documented form is a date exactly when the calendar has that day", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [year, month, day] = [between(random, FIRST_YEAR, LAST_YEAR), between(random, 1, 12), between(random, 1, 31)];
      const name = pick(random, [...MONTH_NAMES_FULL, ...MONTH_NAMES_SHORT]);
      const named = MONTH_NAMES_FULL.indexOf(name) + MONTH_NAMES_SHORT.indexOf(name) + 2;
      const cases: [string, boolean][] = [
        [`${year}-${month}-${day}`, isCalendarDay(year, month, day) || isCalendarDay(year, day, month)],
        [`${month}/${day}/${year}`, isCalendarDay(year, month, day) || isCalendarDay(year, day, month)],
        [`${name} ${day}, ${year}`, isCalendarDay(year, named, day)],
        [`${day} ${name} ${year}`, isCalendarDay(year, named, day)],
        [`${name} ${day}`, isCalendarDay(YEAR, named, day)],
      ];
      cases.forEach(([text, expected]) => assert.equal(isDateText(text, READING), expected, `seed ${baseSeed}: ${text}`));
    });
  });

  it("generated text is an email address exactly when the scan restating the rule says so", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const text = `${randomText(random, EMAIL_ALPHABET)}${pick(random, ["@", ""])}${randomText(random, EMAIL_ALPHABET)}${pick(random, [".com", ".c", ".co1", ""])}`;
      assert.equal(isEmailText(text), referenceEmail(text), `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });

  it("a generated address of atoms and labels is an email address, and breaking it makes it none", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const atoms = Array.from({ length: between(random, 1, 3) }, () => randomText(random, `${LETTERS}0+_'-`) || "a");
      const labels = Array.from({ length: between(random, 1, 3) }, () => randomText(random, LETTERS) || "b");
      const address = `${atoms.join(".")}@${[...labels, "org"].join(".")}`;
      assert.equal(isEmailText(address), true, `seed ${baseSeed}: ${address}`);
      [`${address}.`, `.${address}`, address.replace("@", "@@"), `${address}1`, address.replace("@", " @")].forEach((broken) =>
        assert.equal(isEmailText(broken), false, `seed ${baseSeed}: ${broken}`),
      );
    });
  });

  it("a generated URL is one; with a space, an unlisted scheme or a numeric top label it is not", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const labels = Array.from({ length: between(random, 1, 3) }, () => randomText(random, LETTERS) || "a");
      const host = [...labels, randomText(random, LETTERS).padEnd(2, "x")].join(".");
      const scheme = pick(random, ["", "http://", "https://", "FTP://", "gopher://", "telnet://"]);
      const rest = pick(random, ["", ":8080", "/a/b", "?q=1", "#top", ":1/x?y#z"]);
      const url = `${scheme}${host}${rest}`;
      assert.equal(isUrlText(url), true, `seed ${baseSeed}: ${url}`);
      assert.equal(isUrlText(`${url} x`), false, `seed ${baseSeed}: ${url} x`);
      assert.equal(isUrlText(`web://${host}${rest}`), false, `seed ${baseSeed}: web://${host}`);
      assert.equal(isUrlText(`${scheme}${labels.join(".")}.${between(random, 0, 99)}${rest}`), false, `seed ${baseSeed}: numeric top label`);
    });
  });
});
