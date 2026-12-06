/**
 * A coupon date before 1900-01-01, the first day of Excel's calendar, as Excel's recorded answers
 * treat one: COUPPCD reports it as serial 0 and COUPDAYBS accrues from there, COUPNUM and the bond
 * functions built on the schedule answer #NUM!, and actual/actual counts the date from 1899-12-30,
 * without the one-serial shift the phantom 1900-02-29 gives the days inside the calendar.
 */

/** 1900-01-01. */
const FIRST_CALENDAR_SERIAL = 1;
/** The serial Excel reports for a date before its calendar. */
const BEFORE_CALENDAR_SERIAL = 0;

export const isBeforeCalendar = (serial: number): boolean => serial < FIRST_CALENDAR_SERIAL;

/** The coupon date COUPPCD reports and COUPDAYBS accrues from. */
export const reportedCouponDate = (serial: number): number => (isBeforeCalendar(serial) ? BEFORE_CALENDAR_SERIAL : serial);

/** The day number actual/actual subtracts for a coupon date: its serial, one higher before the calendar. */
export const actualCouponDayNumber = (serial: number): number => (isBeforeCalendar(serial) ? serial + 1 : serial);
