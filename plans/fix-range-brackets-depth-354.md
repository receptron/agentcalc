# fix: bracket dropping beside `:` far faster (#286, part of #354)

Behaviour-preserving: which brackets go is unchanged.

## Where the time went

- `bracketedKind` (rangeOperands.ts) read a group's content with `operandRuns`, which reads every run inside it, and
  each of those read its own bracketed operands again. A chain nested in a bracketed left operand, `((A1):B2):B2`, was
  read again by every chain around it: time exponential in the depth (#354). The reading also went a stack level deeper
  per group.
- `withAllDropped` dropped one pair a pass and read every chain again each pass, so a long run of bracketed operands
  cost the square of its length or more (#286), and `standsAlone` scanned back to the enclosing call for each chain.

## Change

- rangeOperands.ts: a group's kind is kept by its opening token, with its closing token and length checked, in a map a
  caller may share across readings of tokens that only lose tokens. A miss reads the groups inside first, innermost
  first, so no reading recurses per group. A group's content reads only its outermost run (`wholeRun`): an operand
  starting the content holds no outermost `:`, and a run inside brackets ends within them.
- rangeOperandBrackets.ts: the kind map lives across the passes of one rewrite; each token's enclosing bracket is read
  once a pass; the standing chains' brackets are left out in one filter.
- bracketDropBatch.ts (new, pure): which pairs go in one pass. Several go together only where the one-pair-a-pass order
  reaches the same: the first alone when any droppable operand has a neighbour other than a space, `:`, `,`, an
  operator or a bracket on its own side (`#(A1)`, `(A1)(B2)`, `B2!(B2)`); every droppable one in a formula naming no
  sheet; otherwise every droppable one in a term naming no sheet (the formula, a call's argument list, or a group
  holding a comma or operator, which is a calculation or union whose brackets never go, parted at each comma and
  operator outside its groups), and the first chain's first droppable and its droppable calls, and, unless names are
  bound, the same for each chain no other chain holds, meets or touches, with a separator or a call's bracket beside
  it. Where brackets cross or stay open no term is read.
- rangeOperands.ts: where a group's brackets cross (`(SUM(A1:{):SUM(})):B2`), its content is read run by run as on
  main, since a run inside may reach past the outermost `:`. Tokens sharing one object at two places are copied at
  each entry point, so a kind is remembered per place. A group reads ahead only the groups outside every call's
  arguments, since a call is a call whatever they hold.

## Verification

- Old against new: main's two files, copied aside, run beside the new ones over seeded generated formulas (the mixed
  generators already in tests/engine, and a generator of short pieces joined side by side, now
  `neighbouringChainsFormula`), comparing `withRangeOperandBracketsDropped`, `withSheetedChainsWritten`, `rangeChains`,
  `wholeReference`, `loneSheetSpans` and `isRangeWithNonReference`: no difference.
- Each more permissive batching tried on the way (all at once with sheets; without the neighbour rule; a weaker
  isolation; all of an isolated chain's droppables; `#` beside a batched pair) and each mutation of the outermost-run
  scan and of the enclosing-bracket offset made the comparison find differences. The isolation checks and the binding
  check found none when removed: they only narrow a pass towards main's one pair, and are kept as the argued part.
- Kept: the neighbour generator with the two existing properties over it, a pinned case for each guard the comparison
  caught, and a time budget on chains nested deep in a left and a right operand (`NESTED_DEPTH`).

## Left as it is

- A chain nested in a right operand is read as a chain only once its brackets go, so it takes a pass per level: time
  quadratic in that depth, where it was cubic.
- One pass over a chain nested in a left operand still reads each group's content to find its outermost `:`, so a
  single pass is quadratic in that depth; the rewrite as a whole no longer multiplies that by the depth.
- A chain nested in a left operand whose innermost operand names a sheet (`((IF(1,A1,S!B1)):B2):B2…`) still drops a
  pair a pass: each level's chain names the sheet, and with a sheet in the chain the order of drops decides the answer.
- So #354 stays open for these; #286's families, and their grouped and LET-bound forms, are near-linear.
- Plain deep brackets elsewhere in the engine are not this change.
