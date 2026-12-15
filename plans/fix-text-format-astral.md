# Fix: TEXT misreads a format code holding a character outside the Basic Multilingual Plane (#213)

## Problem

- `textFormat.ts` `isTextLetters` stepped through the masked format code with `Array.from` (by code point) and passed
  those positions to `formatCodeLetters.ts` `textLetterRun`, which indexes by UTF-16 unit. An emoji before a letter
  moved the position by one: `=TEXT(5,"😀x")` was `5`, where `=TEXT(5,"⭐x")` is `⭐x`.
- `textLetterRun` read one UTF-16 unit at `start`, so an astral letter (`𠮷`) was never a letter:
  `=TEXT(5,"𠮷")` was `5`, where `=TEXT(5,"漢")` is `漢`.

## Fix

- `isTextLetters` steps by UTF-16 unit. Half of a surrogate pair is neither a letter nor a code character.
- `textLetterRun` reads the code point at `start` and answers the run in UTF-16 units, so the date reader
  (`textDateFormat.ts` `readTextLetters`, which slices by that length) takes an astral letter whole.

## Verification

- `tests/engine/test_textFormatAstral.ts`: the cases above, `textLetterRun`'s units, and generated format codes that
  must answer alike with an astral character and with a two-unit stand-in of its kind (`⭐☆` for an emoji, `漢字` for
  an astral letter). Reverting either file alone turns it red.
- Differential run of old and new over generated format codes and values: every code without an astral character
  answers the same; with one, the new code answers as the stand-in does.
