# test: shared helpers for the duplicated blocks jscpd reports in tests/

## Goal

Code scanning (`.github/workflows/duplication-scan.yml`, category jscpd) reports duplicated blocks across the
suites in `tests/`. Each is a setup, fixture or assertion helper copied from suite to suite. Lift each into a
shared helper module under `tests/engine/` and route the suites through it, without changing what any test checks.

## Rules

- The same formulas and expected values, and the same tests: the test names and counts of every touched suite are
  compared before and after (`tsx --test --test-reporter=tap`, seeds normalised).
- A failure still names its case: a helper takes the message the suite passed, and no list of distinct cases is
  folded into a loop that hides which one failed.
- A deliberate parallel pin (two suites pinning two behaviours side by side) is left and listed in the PR.
- Reference values are never edited.
- One group of related suites per PR, each merged before the next starts.

## Parts

1. Call and draw counting and the lookup sheet: `countedCalls.ts` (`withCountedCalls`), `scriptedAnswers.ts`
   (`measured`, `assertMeasuredAsOracle`), `lookupRows.ts` (`answersBelowOnS`, `LOOKUP_ROWS`,
   `answersOnLookupRows`).
2. Draws below a column and shown answers: `columnBelow.ts` (`rowsBelowColumn`, `ONE_TO_FOUR`, `filledCells`),
   `withScriptedFunction` in `scriptedDraws.ts`, `shownAnswers.ts` (`shown`, `GAP_ROWS`, `drawnBelowGap`) and
   `measuredBesideOwnStream` in `scriptedAnswers.ts`.
3. Draw order, small sheets and per-family checks: `withCyclingRand` (`scriptedDraws.ts`); `rowsBelowColumn`'s
   `names` and `answerInB1` (`columnBelow.ts`); `drawOrder.ts`; `drawnCallTemplates.ts`; `drawnTableDecisions.ts`;
   `ONE_TO_THREE_SHEET`, `answerBesideOneToThree`, `RISING_FALLING_SHEET` (`formulaAnswers.ts`); `taylorAnswers.ts`;
   `placedSheet` / `assertHugeAsInside` (`oversizedSheets.ts`); `describeAnswering` / `describeReadOnce`
   (`argumentReadOnce.ts`); `fitTables.ts`; `isNumber` / `field` (`referenceFixture.ts`); `drawnColumn.ts`;
   `columnCBesideT.ts`.

## Verification

- jscpd with the workflow's flags over `tests/` before and after (counts in each PR body).
- The touched suites' TAP test lists compared on the base and the branch.
- A helper replacing copied code is run beside the copy it replaces, verbatim from main, over generated formulas.
- Mutating a helper (counting nothing) turns the suites that use it red.
