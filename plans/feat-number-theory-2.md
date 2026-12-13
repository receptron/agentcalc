# feat: eleven more number theory functions

Issue: receptron/GUIChatPluginSpreadsheet#1749

## Goal

Match SymPy 1.14.0 for divisor sums, prime counts, modular arithmetic and integer sequences through ordinary spreadsheet formulas. For DISCRETELOG, return the least exponent even when SymPy misses it.

## Design

- Register the eleven Mathematical functions in `number-theory-2.ts`. Reuse the first round's `wholeHandler` and `readWhole`. DIVISORS spills one column, CRT pairs flattened tables in reading order, and the other nine functions operate element by element.
- Derive DIVISORS, DIVISORSIGMA and MOBIUS from FACTORINT's prime powers. Multiply geometric sums for σ and bound the exponent before raising a power.
- Count primes by sieving the distinct values of floor(n/i). Two tables of size O(√n) hold exact integer counts in doubles.
- Test primitive root candidates in increasing order using the prime factors of φ(n). Use quadratic reciprocity for the Jacobi symbol. Merge congruences by dividing out the common factor before taking an inverse.
- For discrete logs, check the shortest exponents while cancelling shared factors, then find the base's order. Solve each prime power one digit at a time with Pohlig–Hellman, combine the results with CRT and verify the power.
- Use the Fibonacci recurrence with separate initial terms and negative-index signs for F and L. Use Euler's pentagonal recurrence in BigInt for partition counts.

## Decisions

- Read digit text through 2^64 − 1 in magnitude. Return `#NUM!` for every answer beyond ±2^53, including individual divisor cells. Reject |n| above 78 for Fibonacci, 76 for Lucas and positive n above 299 for partitions before computing.
- PRIMEPI stops above 10^11. DISCRETELOG allows 100,000 baby steps per prime factor of the order and reuses the table across digits. These limits and the existing factorisation budget give `#NUM!`.
- SymPy 1.14.0 can wrongly reject a logarithm when the base and modulus share a factor. Repeated multiplication shows that 375528^x first reaches 225418 modulo 749402 at x = 117560. Keep this as a regression case.
- A missing generator, inconsistent congruences or absent logarithm gives `#N/A`. DIVISORS(0) gives `#CALC!`. CRT takes remainders first and gives `#VALUE!` for empty or unequal counts.

## Tests

- `tests/tools/generate_number_theory_2_reference.py` uses seed 1749 to write 100 cases per function plus the regression and 30 random nonunit bases for DISCRETELOG. For 1 ≤ n ≤ 10^6, use the first matching power for x from 0 through n and print the number of disagreements with SymPy. `tests/engine/test_numberTheory2.ts` evaluates each case through the engine and checks spills and errors.
- Check domains, array behaviour, limits and exact values. Compare DISCRETELOG with brute force for random n from 2 through 3000 and a, b in [0, n). Replay this check and the generated identities with `NUMBER_THEORY_2_SEED`.
- Run formatting, lint, type checks and the registry documentation test.
