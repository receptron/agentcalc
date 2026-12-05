/**
 * HYPERLINK's value, the one other formulas read: the friendly name as it is, or, without one, the
 * link location as text. Opening the link is the grid's business, not the value's.
 */

import type { CellValue } from "../types";

export function hyperlinkValue(linkText: string, friendlyName: CellValue | undefined): CellValue {
  return friendlyName ?? linkText;
}
