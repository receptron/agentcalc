# Fix: formula scanners miscount positions after a character outside the Basic Multilingual Plane (#158)

## Problem

Several formula scanners stepped through text with `Array.from`, which steps by code point, and then used the
position it gave as a UTF-16 index into the string. Every emoji (or other astral character) before the position
moved it by one. A LAMBDA reader then missed the end of quoted text (`=LAMBDA(x,x)("😀")&LAMBDA(x,[y],x)(5)` was
`#CALC!`), an array literal holding an emoji was `#ERROR!`, a LAMBDA inside later quoted text was evaluated, and the
implicit intersection's rewrite cut the formula in the wrong place.

## Fix

- The three quoted-text scanners (`nameBinding.ts` `endOfQuoted`, `arrayExpression.ts` `endOfLiteral`,
  `translateFormula.ts` `literalEnd`) use `expressionText.ts` `endOfStringLiteral`, which already steps by UTF-16
  unit and honours `\` escapes the same way.
- The bracket and comma scanners (`implicitIntersection.ts` `blankedExcelLiterals` and `pastClosingBracket`,
  `gridSizedReading.ts` `argumentCuts`, `choiceRanges.ts` `enclosingCalls`, `referenceCalls.ts` `closingBracket`)
  step through `codeUnits(text)`, a new helper that splits by UTF-16 unit. Quotes, brackets and commas are all in the
  Basic Multilingual Plane, and half of a surrogate pair never equals one of them.
- `callExtent.ts` `closesBeforeEnd` also steps by code point but answers only whether a bracket closes early, never
  a position, so it is unchanged.

## Verification

- `tests/engine/test_astralScanners.ts`: the issue's formulas, a case for each scanner that its old code fails, and generated
  formulas that must answer alike with an emoji and with a two-unit stand-in in quoted text. Reverting any one of the
  eight scanners to its old code turns the file red.
- Differential run of old and new over generated formulas: every formula without an astral character answers the
  same; with one, the new code answers as the stand-in does, and the old code did not in many of them.
- `argumentCuts`, `enclosingCalls`, `closingBracket` and `pastClosingBracket` are tested directly here. They are
  reached from formulas by an astral character outside double-quoted text, such as a sheet name, unquoted
  (`=INDEX(𠮷!A1:A2,2)`) or single-quoted (`argumentCuts` sees `'𠮷'!A1`); text in double quotes is blanked
  first. `argumentCuts` and `pastClosingBracket` are private and covered through `laterArguments` and
  `withIntersectionsResolved`.
