/** Spaces and full-width spaces, mixed: ja-JP Excel's TRIM reads U+3000 as a space (en-US keeps it; locale splits follow Mac ja-JP). */
const SPACE_RUN = /[ \u3000]+/g;

/** TRIM: `text` without space runs at its ends, and with each run inside shrunk to its first character.
 *  Every other character is kept, the non-breaking space, tabs and line breaks among them, as in Excel. */
export const withoutExtraSpaces = (text: string): string =>
  text.replace(SPACE_RUN, (run: string, offset: number) => {
    const touchesAnEnd = offset === 0 || offset + run.length === text.length;
    return touchesAnEnd ? "" : run.charAt(0);
  });
