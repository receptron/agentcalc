/**
 * The normal fit's loss tail at a confidence: α = 1 − confidence and z = Φ⁻¹(α), for VAR.PARAM and CVAR. Pure.
 */

import { normalQuantile } from "./distribution-math";

export interface LossTail {
  /** Φ⁻¹(1 − confidence). */
  z: number;
  /** The double 1 − confidence, within half a unit of the exact tail, relatively. */
  tail: number;
}

const HALF = 0.5;

/** Below ½, 1 − confidence rounds away a small confidence's digits, so z is −Φ⁻¹(confidence), its exact mirror. */
export function lossTail(confidence: number): LossTail {
  const tail = 1 - confidence;
  return { z: confidence < HALF ? -normalQuantile(confidence) : normalQuantile(tail), tail };
}
