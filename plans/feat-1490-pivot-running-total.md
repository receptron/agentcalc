# feat: pivot Show Values As — Running Total In, Difference From, % Difference From (receptron/GUIChatPluginSpreadsheet#1490)

The share options (% of grand, column and row total) and date grouping shipped with #1517. This adds the
three options that compare a cell with other items of a **base field**.

## Ground truth

- Microsoft, "Show different calculations in PivotTable value fields":
  - Difference From: "the difference from the value of the Base item in the Base field".
  - % Difference From: "the percentage difference from the value of the Base item in the Base field".
  - Running Total In: "the value for successive items in the Base field as a running total".
  - The page does not say how subtotal or grand-total cells are filled. Excel's UI offers `(previous)` and
    `(next)` as base items beside the field's items.
- pandas 3.1.2: the pivot's cells (`groupby(...).agg`), then `cumsum()` along the base field within each
  group of the other fields, and `value - value at the base item` (`diff()` for `(previous)`).
  `tests/tools/generate_pivot_base_reference.py` writes the fixture.

## Rules

A cell is a row node meeting a column node. The base field is a row or a column field, at level k of its axis.

- A cell whose node on the base field's axis fixes an item of the base field (a leaf, or a subtotal at level
  k or deeper) is computed. Its **line** is the cells with the same other-axis node and the same node keys
  except the base field's item. The base field's items, in drawn order, are those under the same outer keys.
- Running Total In: the sum of the line's values over the items up to the cell's own. A blank cell (no source
  rows) stays blank and adds nothing; an error is passed on to its own cell and every later one.
- Difference From: the cell's value less the base item's value in the same line; % Difference From divides that
  by the base item's value (0 is #DIV/0!). The base item is an item, `(previous)` or `(next)`.
- **Blank, not a guessed number:**
  - a cell that totals across the base field (a subtotal above its level, the grand total on its axis);
  - Difference From in the base item's own cells (Excel shows them empty; pandas would give 0);
  - a missing base cell, a first item's `(previous)`, a last item's `(next)`, a base item absent under those
    outer keys, and a blank own cell.
- A value field's function is its aggregation alone, as when shown as is; only the drawn value changes.

## Design

- `pivotSpec.ts`: `SHOW_VALUES_AS` gains `runningTotalIn`, `differenceFrom`, `percentDifferenceFrom`;
  `SHARE_SHOW_VALUES_AS` is the share subset; a value field's `baseField` / `baseItem` are kept in `bases`.
- `pivotTables.ts` reads `baseField` (a row or column field) and `baseItem` (required for the difference
  options; an item, `(previous)` or `(next)`).
- `functions/pivotDrawnAxes.ts` (pure): a drawn pivot's axis nodes from its key cells, parsed by how PIVOTBY
  lays out full subtotals (each block closed by its subtotal, the grand total last), so a blank key is never
  read as a subtotal.
- `functions/pivotBaseShowAs.ts` (pure): the three rules over one value field's cells.
- `functions/pivotShowAs.ts`: `PIVOTSHOWAS(pivot, row_fields, col_fields, value_fields, value, show_as,
  base_field, [base_item])`, an agentcalc function (not Excel's) applying a rule to one value field of a
  table drawn as a pivot draws it.
- `pivotFormula.ts` wraps the drawn table in one `PIVOTSHOWAS` per such value field, before the empty-pivot
  shell and the filter rows.
- GETPIVOTDATA on such a field is `#N/A`: it aggregates the source, and these values depend on other cells.

## Tests

- pandas fixture (both kinds, both axes, previous / next / an item, several functions).
- Both directions: rules over normal lines; blank, error, missing, zero-base, absent item and malformed inputs;
  reading problems for a missing or wrong base field or item.
- Property test with a printed seed (`PIVOT_BASE_SEED` reruns one): on random pivots, Running Total In's
  last item in each line equals the line's sum, and Difference From against `(previous)` summed over a line
  telescopes to last − first.

## Out of scope

- % Running Total In, % Of, % of Parent, Rank: the same machinery, left for a follow-up.
- The plugin's tool schema text, field editor and xlsx export: after the next agentcalc release.
