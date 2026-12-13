# ChangeLog

## 1.0.0

The first release as a package of its own. The engine, its tests and its fixture generators come from `@gui-chat-plugin/spreadsheet` with their history, and the plugin now depends on this package.

- `agentcalc` is what `@gui-chat-plugin/spreadsheet/engine` was, and `agentcalc/custom-functions` is what `@gui-chat-plugin/spreadsheet/engine/custom-functions` was. The names they export are the same, recorded in [engine.api.md](engine.api.md).
- `agentcalc/internal/*` exposes every other engine module, for the plugin. It is not covered by semantic versioning.
