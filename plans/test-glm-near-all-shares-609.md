# test: pin GLM's binomial fit of rows a few successes short of their trials (#609)

## Finding

#609: `GLM` binomial under logit, probit and cloglog answered `#NUM!` for 1e8 trials per row with successes
T − 1, T − 2, T − 4 at x = 0, 1, 2. On main at the time the issue was filed (2af58ba69) that reproduces. On current main
all three links fit: #591, merged since, forms a share's residual above ½ from the link's upper tail 1 − μ taken from η,
which is the fix the issue proposed. The fits agree with statsmodels' to the precision the shares carry.

## Change (test only)

`tests/engine/test_glmShares.ts` pins the case: under logit and probit the fit is the complement's (successes 1, 2, 4)
mirrored, coefficients negated and errors equal, within the share rounding; under cloglog it is a finite fit. Every
fit must answer four finite numbers, so any one link answering `#NUM!` fails it. Red at 2af58ba69 (all three
`#NUM!`) and at the parent of c464161f5 (logit alone `#NUM!`), green on main.
