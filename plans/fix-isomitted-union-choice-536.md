# fix: ISOMITTED of a choice naming a left-out parameter answers alike beside a union (#536)

## Problem

`=LAMBDA(x,ISOMITTED(IF(TRUE,x)))()` answers FALSE, but `=LAMBDA(x,ISOMITTED(IF(TRUE,x,(A1,B1))))()` answered TRUE.
`spreadUnionArguments` (unionArguments.ts) decides a choice that holds a union and writes the argument it chose in its
place, before ISOMITTED reads its argument. The choice became the left-out parameter's text, which `isOmittedText`
accepts. CHOOSE did the same.

## Change

ISOMITTED reads its argument's text, never its value, so `spreadUnionArguments` now opens an ISOMITTED call as one
whose pieces it does not rewrite (`READS_ITS_TEXT`), alongside the calls that evaluate their pieces themselves. A
choice there is left as written, and ISOMITTED answers FALSE for it whatever else the choice holds.

## Scope

Only ISOMITTED's argument is affected. A choice beside a union in any other call is still written as what it chose.
ISOMITTED of the parameter itself, bracketed or not, stays TRUE.

## Tests

tests/engine/test_isOmittedChoice.ts: ISOMITTED of IF, CHOOSE, IFERROR and IFS choices naming the parameter, with and
without a union beside it, given or left out; the parameter itself; a union read through a choice elsewhere; and
`spreadUnionArguments` leaving ISOMITTED's argument as written while still rewriting other calls.
