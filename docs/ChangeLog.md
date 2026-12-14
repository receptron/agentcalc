# ChangeLog

## Unreleased

- New: `POLYDIV`, `POLYGCD`, `POLYFACTOR` and `APART`, exact polynomial division, greatest common divisor, factorization over the integers and partial fractions over the rationals, as sympy's `div`, `gcd`, `factor_list` and `apart` ([#79](https://github.com/receptron/agentcalc/issues/79)).
- New: `NELSONAALEN` (the Nelson-Aalen cumulative hazard, as lifelines' `NelsonAalenFitter`) and `RMST` (the restricted mean survival time, as lifelines' `restricted_mean_survival_time`). See [the function list](https://github.com/receptron/agentcalc/blob/main/docs/functions.md#survival-analysis) ([receptron/GUIChatPluginSpreadsheet#1732](https://github.com/receptron/GUIChatPluginSpreadsheet/issues/1732)).
- New: `MVNORM.DIST` and `MVT.DIST` (the multivariate normal and t densities, as scipy's `multivariate_normal` and `multivariate_t`), `HOTELLING.TEST` (one-sample, paired and two-sample Hotelling's T², as pingouin's `multivariate_ttest`), `BOXM.TEST` (Box's M test of equal covariance matrices, as pingouin's `box_m`) and `MAUCHLY.TEST` (Mauchly's sphericity test, as pingouin's `sphericity`).
- New: eleven number-theory functions, checked against SymPy: `DIVISORS`, `DIVISORSIGMA`, `MOBIUS`, `PRIMEPI`, `PRIMITIVEROOT`, `JACOBISYMBOL`, `CRT` (moduli need not be coprime), `DISCRETELOG`, `FIBONACCI`, `LUCAS` and `PARTITIONS`. See [the function list](https://github.com/receptron/agentcalc/blob/main/docs/functions.md) ([#46](https://github.com/receptron/agentcalc/pull/46)).
- New: `PLS` (partial least squares, as scikit-learn's `PLSRegression`) and `MDS` (classical multidimensional scaling, as scikit-learn's `ClassicalMDS`). See [the function list](https://github.com/receptron/agentcalc/blob/main/docs/functions.md#multivariate-analysis) ([#41](https://github.com/receptron/agentcalc/pull/41)).
- Changed: over a RESAMPLE period with no dates, or a ROLLING duration window with no points under min_periods 0, `PRODUCT` answers 1 and `COUNTBLANK` answers 0, as pandas' product and count of nothing; both were `#N/A` ([#22](https://github.com/receptron/agentcalc/pull/22), [#33](https://github.com/receptron/agentcalc/pull/33)).
- Docs: an [API reference](https://receptron.github.io/agentcalc/) built from the source by TypeDoc, with a comment on every export ([#14](https://github.com/receptron/agentcalc/pull/14)). The engine guide and the function list describe the engine in its own terms ([#55](https://github.com/receptron/agentcalc/pull/55)). No exported name changes.
- Fixed: `"constructor"` and `"__proto__"` as a bound of LINPROG, MILP or MINIMIZE, or a limit of INTEGRATE, are `#VALUE!` as any other unknown word is, not `#NUM!` or a bound of their own ([#40](https://github.com/receptron/agentcalc/issues/40)).
- Fixed: a bound cell that is a reference to a blank cell is no bound, as the docs say, in LINPROG, MILP, MINIMIZE, MAXIMIZE and their `.SCALAR` forms; it was read as 0 ([#39](https://github.com/receptron/agentcalc/issues/39)).
- Fixed: `TAYLOR` of a function through `TANH` keeps its coefficients where `TANH` saturates or `SINH` and `COSH` overflow (`=TAYLOR(LAMBDA(x,TANH(1000*x)),1,3)` is `1, 0, 0, 0`, not `#NUM!`). TANH's series comes from its own recurrence instead of `SINH`/`COSH`, whose overflow made the whole answer `#NUM!` ([#26](https://github.com/receptron/agentcalc/issues/26), [#61](https://github.com/receptron/agentcalc/pull/61)).
- Fixed: an unquoted span of sheets may start at a sheet named TRUE or FALSE: `=SUM(FALSE:Sheet2!$D4)` reads as `'FALSE':Sheet2!$D4` does, as LibreOffice reads it, not as the logical value. Where no such sheet exists it is `#REF!`, as the quoted spelling is; it was `#VALUE!` ([#20](https://github.com/receptron/agentcalc/pull/20), [receptron/GUIChatPluginSpreadsheet#1764](https://github.com/receptron/GUIChatPluginSpreadsheet/issues/1764)).
- Fixed: `DIST.FIT` with genextreme no longer answers a fit collapsed onto the smallest value (a scale near 0, which is no maximum); a sample whose climbs only reach that spike is `#NUM!`, as t's is ([#38](https://github.com/receptron/agentcalc/issues/38)).

## 1.1.0

- New: `describeFunction(name)` tells how a function a formula may call is called. It answers a `FunctionDescription`, also exported: the function's upper-case name, category, the bounds on its argument count and a one-line description. It answers `undefined` for a name `registeredFunctionsByCategory()` does not list. See [the engine guide](https://github.com/receptron/agentcalc/blob/main/docs/engine.md) ([#7](https://github.com/receptron/agentcalc/issues/7)).
- Fixed: a cell holding only whitespace (spaces, tabs, line breaks) is text, not a blank cell. `ISBLANK` answers FALSE, `LEN` counts the characters, `COUNTA` counts it, and it blocks a spill or a pivot anchor as any value does ([#15](https://github.com/receptron/agentcalc/pull/15)).
- Fixed: brackets around a whole call passed as an argument only group: `=SUM((IFERROR(B1:C1,"#")),1)` answers what it does without them, not `#VALUE!` ([#16](https://github.com/receptron/agentcalc/pull/16)).

## 1.0.0

The first release as a package of its own. The engine, its tests and its fixture generators come from `@gui-chat-plugin/spreadsheet` with their history, and the plugin now depends on this package.

- `agentcalc` is what `@gui-chat-plugin/spreadsheet/engine` was, and `agentcalc/custom-functions` is what `@gui-chat-plugin/spreadsheet/engine/custom-functions` was. The names they export are the same, recorded in [engine.api.md](engine.api.md).
- `agentcalc/internal/*` exposes every other engine module, for the plugin. It is not covered by semantic versioning.
- The binomial and Poisson terms (Loader 2000) and the incomplete gamma near its mean (Temme 1979) are written anew from the papers. Answers move in the last digits only, and where they move the new ones are the closer to 60-digit references.
