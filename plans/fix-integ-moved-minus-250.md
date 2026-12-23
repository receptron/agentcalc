# fix: INTEG.TEXT keeps a body's unary minus on a factor the engine's minus may leave unchanged (#250)

## Problem

`ExactWriter.multiply` and `divide` moved a unary minus off either operand to the front of the product. The engine's
unary minus (unaryMinus.ts) leaves a value from 0 up to below 2^-1026 unchanged, so `(-y)*x` with y = 1E-310 is
positive in the body, while the written `-(y*(1/2*x^2))` negates a normal product and is negative.

## Rule

`negatesExactly` (symbolic-exact-writer.ts, pure): the engine's minus negates a node at every value when it is a
number outside that range (`-1E-310` keeps its minus), a product or quotient, or a power with a number exponent the
engine takes as its loop of multiplies (`takesMultiplyLoop`), each of which the engine flushes from the subnormal range,
or the negation of one of these. Any other power keeps its minus: a fractional, written or huge exponent can leave a
subnormal (`0.5^1029.5`).

Two kinds of minus reach the writer, and it cannot tell them apart by node (nodes are interned):

- a minus the body writes on a factor free of x, which the engine evaluates with its own minus;
- a minus a rule writes itself (by parts, `-(x*COS(x))`), which is the mathematical negation.

So the distinction is made where a body's factor is placed: `multiplyFactor` and `divideByFactor` keep a body
factor's minus on it unless `negatesExactly` holds for its operand, and still move out a minus the rule wrote on the
other side (the product it lands on is a true negation). `multiply` and `divide` keep moving every minus, as they did.
The call sites that place a body's factor (the product rule's sides, the quotient rule's divisor and numerator, a
term free of x as c·x, and the factors free of x applied to a product with x on both sides, `appliedConstants`) use
the new methods.

Moving every minus only off a negatable operand was tried first and rejected: it also kept a rule's own minus on a
parameter (`-x*COS(x)`), which is the wrong reading of a mathematical negation where x is tiny and the other factor
large.

DERIV.TEXT does not use ExactWriter (it builds with Algebra), so it is unaffected. `add`, `subtract` and the double
negation in `negate` build sums of the rules' own results; probed at y = 1E-310 (`-y`, `x + -y`, `-(-y)`), each text
keeps the body's sign.

## Verification

- `negatesExactly` both directions, powers included; `multiplyFactor` / `divideByFactor` for each operand kind and for
  a minus on the other side.
- End to end at y = 1E-310, through each place a body's factor is written (either side of a product, the factors
  applied to a product with x on both sides, a numerator, a divisor, a term free of x) and a power the engine leaves
  subnormal (`-(0.5^1029.5)*x`): the definite value has the body's sign. Reverting any one site, or accepting every
  power, turns a case red.
- Old-vs-new over generated bodies with minuses on parameters, sums, calls and products: equal values at an ordinary
  point, no answer changing between text and error.
