# test: tighten the MNULL, MORTH and MCOND tests (#95)

Test-only: the engine already answers each case; these pin it.

## Changes

- `checkNullCompletion` pads the full MQR with every resolved right vector (σ > σmax·ε), those rcond discards included,
  not just the retained ones, so the engine's order — resolved vectors by singular value, then the implicit zeros — is
  what it expects. The fixture gains `=MNULL({10,0,0,0;0,0,1,0},0.2)`, whose answer is `[e₃, e₂, e₄]`; the old
  checker fails on it.
- A basis whose spectrum repeats only in part is checked by groups of tied singular values: a distinct value's vector
  alone, a run of tied values by its projector (beside the whole projector, as before). The fixture gains
  `=MORTH({3,0,0;0,2,0;0,0,2})` and its MNULL. The tie is the generator's `SIGN_TIE`.
- `=MNULL({1,0,0,0;0,1E-15,0,0;0,4E-17,1E-15,0},1E-14)` satisfies NᵀN = I.
- `=MCOND({1,0;0,1E-16})` is 1E16 and with -2 it is 1E-16.

The generator appends its new matrices after the random draws, so the earlier cases are unchanged.

## Verification

- A mutant that swaps MORTH's first two columns only where the two smaller singular values tie passes the old checker
  and fails the new one at column 0.
- The old checker fails on the new MNULL fixture case with the engine unchanged.
