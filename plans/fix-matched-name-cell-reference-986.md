# fix: a name whose upper case reads as a cell reference may not be bound (#986)

## Problem

Bound names, LAMBDA parameters and defined names are matched upper-cased (`nameBinding.ts` `sameName`,
`plainLetReference.ts`'s scope, the defined-name table), but `isValidName` and `nameSpellingProblem` checked only the
name as written. A name such as `ı1` (dotless i), `ſ1` or `ﬁ1` passed, then stood for every written `I1`, `S1`, `FI1`:
`LET(ı1,A3,I1:I1)` answered A3:A3 while `plainLetReference` read the written I1:I1, so with A3 and I1 equal,
`=ROWS(LET(ı1,A3,I1:I1):A4)` read I1:A4. A defined name `ı1` likewise answered for `=I1`, and `falſe` matched FALSE.

## Excel

Microsoft's LET page: a name "cannot ... conflict with range syntax"; the defined-name rules: names "cannot be the same
as a cell reference" and are not case-sensitive. A name equal to a cell reference once case is ignored is therefore no
valid name, and the engine ignores case by upper-casing.

## Rule (stated as what is permitted)

A name may be bound when it is spelled as a name and neither it nor its matched form (`matchedForm`, upper-cased, the
form every binding is compared in) reads as a cell reference, TRUE/FALSE, or a call the engine writes. Anything else is
refused: `#NAME?` in LET and a called LAMBDA, a spelling problem for a defined name.

## Change

- `boundNames.ts`: `matchedForm`, and `matchesCellReference` / `matchesLogical` / `matchesEngineName` that read a name as
  written or as matched; `isValidName` builds on them.
- `definedNames.ts` `nameSpellingProblem` uses the same three predicates.
- `nameBinding.ts` `sameName` and `plainLetReference.ts`'s scope compare through `matchedForm`, so the matching and the
  validity check cannot drift apart.
- `let-lambda.ts`: an uncalled LAMBDA whose parameter is matched as a cell is `#CALC!`, as one written as a cell is.

`isCellReferenceName` itself is unchanged: its other callers ask whether written text is a reference, and `ı1` written is
a name to the tokenizer.

## Left out

The fold itself stays JavaScript's full upper case (`ß` as `SS`, `ﬀ` as `FF`), not Excel's one-unit UPPER; changing how
names are compared is a separate question. Its effect here: a ligature name whose full upper case is a cell (`ﬁ1`) is
refused, where Excel, comparing by its simple mapping, may accept it.

## Tests

`tests/engine/test_matchedNameValidity.ts`: over every BMP unit in cell-, logical- and engine-call-shaped templates, a
bindable name's matched form is never reserved and nothing else is refused; the issue's formulas are `#NAME?` and pass no
reference; `ǰ`, `ıa` stay bound; the defined name is refused; generated names in LET answer their binding or `#NAME?` as
`isValidName` says.

`tests/engine/test_letUnionProbeOnce.ts` bound `falſe` to capture a written FALSE; those formulas are now `#NAME?`, and
the union probe still treats them as possibly answering a union.
