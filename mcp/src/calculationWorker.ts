import { parentPort } from "node:worker_threads";
import { isCalculationRequest, runCalculation, STARTED_NOTICE, type CalculationReply } from "./calculation.ts";

const reply = (message: unknown): CalculationReply =>
  isCalculationRequest(message) ? runCalculation(message) : { kind: "failure", message: "the worker was sent something that is not a calculation request" };

parentPort?.on("message", (message: unknown) => {
  parentPort?.postMessage(STARTED_NOTICE);
  parentPort?.postMessage(reply(message));
});
