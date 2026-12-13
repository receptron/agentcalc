#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CalculationPool } from "./calculationPool.ts";
import { createServer } from "./server.ts";

const pool = new CalculationPool();
const server = createServer(pool);
server.server.onclose = () => void pool.close();
await server.connect(new StdioServerTransport());
