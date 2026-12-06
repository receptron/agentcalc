/**
 * How an exact lookup compares two texts. Excel's XLOOKUP and XMATCH compare as `=` does (ß is ss,
 * ｶﾞ is ガ); MATCH, VLOOKUP and HLOOKUP fold character by character, so those stay apart there.
 */
import { collationIdentity } from "./textCollation";
import { characterFold } from "./textFold";

export type LookupTextRule = "collation" | "characters";

/** A string two texts share exactly when the rule finds them equal. */
export const lookupTextKey = (text: string, rule: LookupTextRule): string => (rule === "collation" ? collationIdentity(text) : characterFold(text));
