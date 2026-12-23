# feat: CROSTON (#391)

## Goal

Intermittent-demand forecasting: classic, sba, optimized, tsb and adida, as statsforecast 2.1.1.

## Design

- `CROSTON(values, [method], [horizon], [alpha])`: a flat forecast spilled down horizon rows.
- Ported from statsforecast's `models.py` (`_croston_classic`, `_croston_sba`, `_croston_optimized`, `_tsb`,
  `_adida`) and `src/ses.cpp` (`ses_forecast`, `ses_sse`, `golden_section_ses`, `chunk_forecast`).
- alpha: one or two values (sizes, intervals / probability), 0.1 by default; SBA uses 1 − α/2 of the intervals'
  smoothing (0.95 at the default, statsforecast's constant). Searching methods refuse an alpha.
- Values must be at or above 0, none missing.

## Ground truth

`tests/tools/generate_croston_reference.py` runs statsforecast itself (a Python 3.12 venv: its 3.15 build
crashes). statsforecast's arm64 build fuses multiply-adds, so its golden-section search on a flat objective follows
build-specific rounding; the generator also writes an unfused line-for-line port of ses.cpp, which the engine
matches tightly, and statsforecast is checked where the objective is not flat.

## Files

- `src/engine/functions/croston-math.ts`, `croston.ts`; `tests/engine/test_croston.ts`,
  `test_crostonReference.ts`, fixture `croston-reference.json`; `docs/functions.md` (new section at the end),
  `docs/ChangeLog.md`.
