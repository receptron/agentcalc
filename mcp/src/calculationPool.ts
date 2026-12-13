import { Worker } from "node:worker_threads";
import { isCalculationReply, STARTED_NOTICE, type CalculationReply, type CalculationRequest } from "./calculation.ts";
import { CALCULATION_TIMEOUT_MS, MAX_IDLE_WORKERS, WORKER_HEAP_LIMIT_MB, WORKER_START_TIMEOUT_MS } from "./limits.ts";

export interface CalculationPoolOptions {
  timeout_ms?: number;
  heapLimit_mb?: number;
  maxIdleWorkers?: number;
}

const MS_PER_SECOND = 1_000;

// The worker beside this module: .ts when run from source (tests), .js once built.
const WORKER_URL = new URL(`./calculationWorker${import.meta.url.slice(import.meta.url.lastIndexOf("."))}`, import.meta.url);

const timeoutMessage = (timeout_ms: number): string =>
  `The calculation ran longer than ${timeout_ms / MS_PER_SECOND} s and was stopped. Give fewer cells, or formulas that spill or loop over less.`;

const startMessage = (): string => `The calculation worker did not start within ${WORKER_START_TIMEOUT_MS / MS_PER_SECOND} s; try again.`;

const memoryMessage = (heapLimit_mb: number): string =>
  `The calculation needed more than ${heapLimit_mb} MB and was stopped. Give fewer cells, or formulas that spill less.`;

const isOutOfMemory = (error: Error): boolean => "code" in error && error.code === "ERR_WORKER_OUT_OF_MEMORY";

/**
 * Runs each calculation in a worker thread, so one that runs too long or needs too much memory is stopped
 * without stopping the server. Workers are kept warm between calls; a stopped one is replaced.
 */
export class CalculationPool {
  private readonly idle: Worker[] = [];
  private readonly timeout_ms: number;
  private readonly heapLimit_mb: number;
  private readonly maxIdleWorkers: number;

  constructor(options: CalculationPoolOptions = {}) {
    this.timeout_ms = options.timeout_ms ?? CALCULATION_TIMEOUT_MS;
    this.heapLimit_mb = options.heapLimit_mb ?? WORKER_HEAP_LIMIT_MB;
    this.maxIdleWorkers = options.maxIdleWorkers ?? MAX_IDLE_WORKERS;
    this.release(this.spawn());
  }

  run(request: CalculationRequest): Promise<CalculationReply> {
    const worker = this.idle.pop() ?? this.spawn();
    worker.ref();
    return new Promise((resolve) => this.watch(worker, request, resolve));
  }

  /** Ends the idle workers; a calculation still running ends with its call. */
  async close(): Promise<void> {
    await Promise.all(this.idle.splice(0).map((worker) => worker.terminate()));
  }

  private spawn(): Worker {
    const worker = new Worker(WORKER_URL, { resourceLimits: { maxOldGenerationSizeMb: this.heapLimit_mb } });
    // An idle worker that dies is dropped; the listener also keeps its error from going unhandled.
    const drop = (): void => {
      const index = this.idle.indexOf(worker);
      if (index >= 0) this.idle.splice(index, 1);
    };
    worker.on("error", drop).on("exit", drop);
    return worker;
  }

  private release(worker: Worker): void {
    if (this.idle.length >= this.maxIdleWorkers) {
      void worker.terminate();
      return;
    }
    worker.unref();
    this.idle.push(worker);
  }

  /** Ends a stopped worker and warms another in its place, so the next call does not wait for one to load. */
  private replace(worker: Worker): void {
    void worker.terminate();
    if (this.idle.length < this.maxIdleWorkers) this.release(this.spawn());
  }

  private watch(worker: Worker, request: CalculationRequest, resolve: (reply: CalculationReply) => void): void {
    const stop = (message: string) => () => settle({ kind: "refused", message }, false);
    const timer = { current: setTimeout(stop(startMessage()), WORKER_START_TIMEOUT_MS) };
    const onMessage = (message: unknown): void => {
      if (message === STARTED_NOTICE) return this.restart(timer, stop(timeoutMessage(this.timeout_ms)));
      settle(isCalculationReply(message) ? message : { kind: "failure", message: "the worker answered something that is not a reply" }, true);
    };
    const onError = (error: Error): void =>
      settle(isOutOfMemory(error) ? { kind: "refused", message: memoryMessage(this.heapLimit_mb) } : { kind: "failure", message: error.message }, false);
    const onExit = (code: number): void => settle({ kind: "failure", message: `the calculation worker exited with code ${code}` }, false);
    const settle = (reply: CalculationReply, keepWorker: boolean): void => {
      clearTimeout(timer.current);
      worker.off("message", onMessage).off("error", onError).off("exit", onExit);
      if (keepWorker) this.release(worker);
      else this.replace(worker);
      resolve(reply);
    };
    worker.on("message", onMessage).on("error", onError).on("exit", onExit);
    worker.postMessage(request);
  }

  /** The calculation's own time limit, armed once the worker has taken the request. */
  private restart(timer: { current: NodeJS.Timeout }, expire: () => void): void {
    clearTimeout(timer.current);
    timer.current = setTimeout(expire, this.timeout_ms);
  }
}
