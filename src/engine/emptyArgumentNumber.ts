// A number place reads an argument written empty as a blank cell reads, 0: `=ATAN2(1,)` is 0 and
// `=COMBIN(3,)` 1. Empty text written there (`=ATAN2(1,"")`) is text, and stays #VALUE!.

import type { SpreadsheetError } from "./spreadsheet-errors";

/** The number an argument written empty stands for in a number place. */
export const EMPTY_ARGUMENT_NUMBER = 0;

/** Whether `arg`, an argument as written, is empty (spaces only). */
export const isWrittenEmpty = (arg: string): boolean => arg.trim() === "";

/** `arg` read as a number by `read`, unless it is written empty: 0 then, without reading it. */
export const numberWritten = (arg: string, read: (arg: string) => number | SpreadsheetError): number | SpreadsheetError =>
  isWrittenEmpty(arg) ? EMPTY_ARGUMENT_NUMBER : read(arg);
