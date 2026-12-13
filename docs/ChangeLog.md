# ChangeLog

## Unreleased

- New: AIRY, FRESNEL, SICI, SHICHI, DAWSON, ERFINV, ERFCINV, ERFCX, SPHBESSELJ, SPHBESSELY, HERMITE, LAGUERRE, CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER, JACOBIP and GAUSSNODES, more of scipy.special's real special functions: the Airy functions, the Fresnel, sine and cosine integrals, Dawson's integral, the inverse and scaled error functions, the spherical Bessel functions, the classical orthogonal polynomials and Gauss quadrature rules. See [the function list](https://github.com/receptron/agentcalc/blob/main/docs/functions.md) ([receptron/GUIChatPluginSpreadsheet#1745](https://github.com/receptron/GUIChatPluginSpreadsheet/issues/1745)).

## 1.1.0

- New: `describeFunction(name)` tells how a function a formula may call is called. It answers a `FunctionDescription`, also exported: the function's upper-case name, category, the bounds on its argument count and a one-line description. It answers `undefined` for a name `registeredFunctionsByCategory()` does not list. See [the engine guide](https://github.com/receptron/agentcalc/blob/main/docs/engine.md) ([#7](https://github.com/receptron/agentcalc/issues/7)).
- Fixed: a cell holding only whitespace (spaces, tabs, line breaks) is text, not a blank cell. `ISBLANK` answers FALSE, `LEN` counts the characters, `COUNTA` counts it, and it blocks a spill or a pivot anchor as any value does ([#15](https://github.com/receptron/agentcalc/pull/15)).
- Fixed: brackets around a whole call passed as an argument only group: `=SUM((IFERROR(B1:C1,"#")),1)` answers what it does without them, not `#VALUE!` ([#16](https://github.com/receptron/agentcalc/pull/16)).

## 1.0.0

The first release as a package of its own. The engine, its tests and its fixture generators come from `@gui-chat-plugin/spreadsheet` with their history, and the plugin now depends on this package.

- `agentcalc` is what `@gui-chat-plugin/spreadsheet/engine` was, and `agentcalc/custom-functions` is what `@gui-chat-plugin/spreadsheet/engine/custom-functions` was. The names they export are the same, recorded in [engine.api.md](engine.api.md).
- `agentcalc/internal/*` exposes every other engine module, for the plugin. It is not covered by semantic versioning.
- The binomial and Poisson terms (Loader 2000) and the incomplete gamma near its mean (Temme 1979) are written anew from the papers. Answers move in the last digits only, and where they move the new ones are the closer to 60-digit references.
