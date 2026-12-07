/** What a LET name stands for when its value is written empty (`LET(x,,x)`). Pure. */

import { BLANK_ELEMENT_CALL } from "./blankElement";

/** The blank element for a value written empty: as Excel records, it is 0 where a number is read
 *  (`LET(x,,y,2,x+y)` is 2), shows as 0, and ISBLANK reads it as blank; as a blank cell, it is "" where
 *  text is read. Null for a value that is written. */
export const emptyValueText = (written: string): string | null => (written.trim() === "" ? BLANK_ELEMENT_CALL : null);
