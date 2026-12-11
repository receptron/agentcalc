// Rewrites docs/engine.api.md from the engine's public entries: `yarn api:report`.

import { writeFileSync } from "node:fs";
import { ENGINE_API_REPORT_PATH, currentEngineApiReport } from "./engineApiReport.ts";

writeFileSync(ENGINE_API_REPORT_PATH, currentEngineApiReport());
console.log(`wrote ${ENGINE_API_REPORT_PATH}`);
