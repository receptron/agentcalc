/**
 * The names a date code writes under a locale tag (`[$-407]mmmm` is `März`): the tag in a format
 * code's first section, a hex LCID or a language tag, chooses the language of its month and weekday
 * names and its AM/PM markers. Pure: a section in, a name table out (null for English).
 */

import { DAY_NAMES_FULL, DAY_NAMES_SHORT, MONTH_NAMES_FULL, MONTH_NAMES_SHORT, type NameList } from "./date-utils";

export interface LocaleNames {
  monthsFull: NameList;
  monthsShort: NameList;
  daysFull: NameList;
  daysShort: NameList;
  /** What `AM/PM` writes before and after noon. */
  meridiem: readonly [string, string];
}

export const ENGLISH: LocaleNames = {
  monthsFull: MONTH_NAMES_FULL,
  monthsShort: MONTH_NAMES_SHORT,
  daysFull: DAY_NAMES_FULL,
  daysShort: DAY_NAMES_SHORT,
  meridiem: ["AM", "PM"],
};

// Each table as Mac Excel 365 writes it (formulon's locale_tokens goldens, alike in en-US and ja-JP;
// Windows Excel differs in a few abbreviations and follows its own locale data).
export const JAPANESE: LocaleNames = {
  monthsFull: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  monthsShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  daysFull: ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"],
  daysShort: ["日", "月", "火", "水", "木", "金", "土"],
  meridiem: ["午前", "午後"],
};

const GERMAN: LocaleNames = {
  monthsFull: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  monthsShort: ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
  daysFull: ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"],
  daysShort: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
  meridiem: ["AM", "PM"],
};

const FRENCH: LocaleNames = {
  monthsFull: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  monthsShort: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  daysFull: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  daysShort: ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."],
  meridiem: ["AM", "PM"],
};

const CHINESE_SIMPLIFIED: LocaleNames = {
  monthsFull: ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"],
  monthsShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  daysFull: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
  daysShort: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  meridiem: ["上午", "下午"],
};

const KOREAN: LocaleNames = {
  monthsFull: ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"],
  monthsShort: ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"],
  daysFull: ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"],
  daysShort: ["일", "월", "화", "수", "목", "금", "토"],
  meridiem: ["오전", "오후"],
};

const THAI: LocaleNames = {
  monthsFull: ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"],
  monthsShort: ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."],
  daysFull: ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"],
  daysShort: ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"],
  meridiem: ["AM", "PM"],
};

const SPANISH: LocaleNames = {
  monthsFull: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
  monthsShort: ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."],
  daysFull: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
  daysShort: ["do.", "lu.", "ma.", "mi.", "ju.", "vi.", "sá."],
  meridiem: ["a. m.", "p. m."],
};

const SPANISH_MEXICO: LocaleNames = {
  monthsFull: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
  monthsShort: ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."],
  daysFull: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
  daysShort: ["dom.", "lun.", "mar.", "mié.", "jue.", "vie.", "sáb."],
  meridiem: ["a. m.", "p. m."],
};

const PORTUGUESE_BRAZIL: LocaleNames = {
  monthsFull: ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
  monthsShort: ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."],
  daysFull: ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"],
  daysShort: ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."],
  meridiem: ["AM", "PM"],
};

const RUSSIAN: LocaleNames = {
  monthsFull: ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
  monthsShort: ["янв.", "февр.", "март", "апр.", "май", "июнь", "июль", "авг.", "сент.", "окт.", "нояб.", "дек."],
  daysFull: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
  daysShort: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
  meridiem: ["AM", "PM"],
};

const CHINESE_TRADITIONAL: LocaleNames = {
  monthsFull: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  monthsShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  daysFull: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
  daysShort: ["週日", "週一", "週二", "週三", "週四", "週五", "週六"],
  meridiem: ["上午", "下午"],
};

/** The Taiwan calendar's names (`[$-40404]mmmm` is `三月`): Traditional Chinese with its months in kanji numerals. */
export const TAIWAN_CALENDAR: LocaleNames = { ...CHINESE_TRADITIONAL, monthsFull: CHINESE_SIMPLIFIED.monthsFull };

const ITALIAN: LocaleNames = {
  monthsFull: ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"],
  monthsShort: ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"],
  daysFull: ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"],
  daysShort: ["dom", "lun", "mar", "mer", "gio", "ven", "sab"],
  meridiem: ["AM", "PM"],
};

const DUTCH: LocaleNames = {
  monthsFull: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
  monthsShort: ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"],
  daysFull: ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"],
  daysShort: ["zo", "ma", "di", "wo", "do", "vr", "za"],
  meridiem: ["AM", "PM"],
};

const LOCALE_TAG = /\[\$[^\]-]*-([^\]]*)\]/;
// Quoted text and an escaped character are literal: a `[$-411]` written there names no locale.
const LITERAL_TEXT = /"[^"]*(?:"|$)|\\./g;
// An LCID's low 16 bits name the locale (the bytes above choose a calendar or numerals); its low
// 10 bits the language, the 6 above them the region.
const LCID_MASK = 0xffff;
const LANGUAGE_MASK = 0x3ff;
const HEX = /^[0-9a-f]+$/i;

// A language's names whatever its region, where the recordings show its regions alike (de-CH, fr-BE,
// it-CH, nl-BE); Spanish, Portuguese and Chinese differ by region and are read below.
const BY_LANGUAGE: Record<string, LocaleNames> = {
  ja: JAPANESE,
  de: GERMAN,
  fr: FRENCH,
  it: ITALIAN,
  nl: DUTCH,
  ko: KOREAN,
  th: THAI,
  ru: RUSSIAN,
  pt: PORTUGUESE_BRAZIL,
};
const LCID_LANGUAGES: Record<number, string> = {
  0x04: "zh",
  0x07: "de",
  0x0a: "es",
  0x0c: "fr",
  0x10: "it",
  0x11: "ja",
  0x12: "ko",
  0x13: "nl",
  0x16: "pt",
  0x19: "ru",
  0x1e: "th",
};
const SPANISH_MEXICO_LCID = 0x080a;
const CHINESE_TRADITIONAL_LCIDS: ReadonlySet<number> = new Set([0x0404, 0x0c04, 0x1404]);
const CHINESE_TRADITIONAL_SUBTAGS: ReadonlySet<string> = new Set(["HANT", "TW", "HK", "MO"]);

/** The locale a tag names: its language (a lowercase ISO code) and the regions that change its names. */
export interface TagLocale {
  language: string;
  isMexico: boolean;
  isTraditional: boolean;
}

/** The names of a locale: Mexico's Spanish and Traditional Chinese when the region says so. */
function namesOfLocale({ language, isMexico, isTraditional }: TagLocale): LocaleNames | null {
  if (language === "es") return isMexico ? SPANISH_MEXICO : SPANISH;
  if (language === "zh") return isTraditional ? CHINESE_TRADITIONAL : CHINESE_SIMPLIFIED;
  return BY_LANGUAGE[language] ?? null;
}

/** A hex LCID's locale (`411`, `30411`, `0040C`), or null for a language not covered. */
function localeOfLcid(hex: string): TagLocale | null {
  const lcid = Number.parseInt(hex, 16) & LCID_MASK;
  const language = LCID_LANGUAGES[lcid & LANGUAGE_MASK];
  return language === undefined ? null : { language, isMexico: lcid === SPANISH_MEXICO_LCID, isTraditional: CHINESE_TRADITIONAL_LCIDS.has(lcid) };
}

/** A language tag's locale (`de`, `zh-Hant`, `th-TH,107`), whatever language it names. */
function localeOfLanguageTag(tag: string): TagLocale {
  const [language = "", ...subtags] = (tag.split(",")[0] ?? "").split("-").map((part) => part.toUpperCase());
  return {
    language: language.toLowerCase(),
    isMexico: subtags.includes("MX"),
    isTraditional: subtags.some((subtag) => CHINESE_TRADITIONAL_SUBTAGS.has(subtag)),
  };
}

/** The tag in a section outside its quoted text (`411`, `de`, "" for `[$-]`), or undefined for none. */
export const localeTagOf = (section: string): string | undefined => LOCALE_TAG.exec(section.replace(LITERAL_TEXT, ""))?.[1];

/** Whether a section holds a locale tag (`[$-411]`, `[$€-407]`, `[$-]`). */
export const hasLocaleTag = (section: string): boolean => localeTagOf(section) !== undefined;

/** The covered locale the tag in `firstSection` names, or null for none, English or an unknown locale.
 *  A tag that is a language code (`de`, though hex) is read as one before as an LCID. */
export function tagLocaleOf(firstSection: string): TagLocale | null {
  const tag = localeTagOf(firstSection);
  if (tag === undefined || tag === "") return null;
  const byLanguage = localeOfLanguageTag(tag);
  if (namesOfLocale(byLanguage) !== null) return byLanguage;
  return HEX.test(tag) ? localeOfLcid(tag) : null;
}

/** The LCID the tag in `firstSection` is read as (`30411`), or null for no tag, a language tag, or a hex
 *  one read as a covered language (`de`). */
export function tagLcidOf(firstSection: string): number | null {
  const tag = localeTagOf(firstSection);
  if (tag === undefined || !HEX.test(tag) || namesOfLocale(localeOfLanguageTag(tag)) !== null) return null;
  return Number.parseInt(tag, 16);
}

/** The names the locale tag in `firstSection` chooses, or null for none, English or an unknown locale. */
export function localeNamesOf(firstSection: string): LocaleNames | null {
  const locale = tagLocaleOf(firstSection);
  return locale === null ? null : namesOfLocale(locale);
}

/** Whether `b` writes the Buddhist year: with no locale tag, or under a Thai one. Any other tag, even
 *  `[$-]` or a numeral system's, makes it the Gregorian year (`[$-409]b` is `24` in 2024). */
export function writesBuddhistYear(firstSection: string): boolean {
  return !hasLocaleTag(firstSection) || tagLocaleOf(firstSection)?.language === "th";
}
