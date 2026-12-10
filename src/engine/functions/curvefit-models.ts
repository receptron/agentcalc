/** CURVEFIT's named models: each curve, at one x, and its parameters' names, in the order they are given and spilled. */

export const MODEL_NAMES = ["exp", "exp_offset", "power", "logistic", "gompertz"] as const;

export type ModelName = (typeof MODEL_NAMES)[number];

export interface CurveModel {
  names: string[];
  at: (x: number, parameters: readonly number[]) => number;
}

export const CURVE_MODELS: Readonly<Record<ModelName, CurveModel>> = {
  // a·e^(b·x)
  exp: { names: ["a", "b"], at: (x, [a = 0, b = 0]) => a * Math.exp(b * x) },
  // a·e^(b·x) + c
  exp_offset: { names: ["a", "b", "c"], at: (x, [a = 0, b = 0, c = 0]) => a * Math.exp(b * x) + c },
  // a·x^b
  power: { names: ["a", "b"], at: (x, [a = 0, b = 0]) => a * x ** b },
  // L / (1 + e^(−k·(x − x0)))
  logistic: { names: ["L", "k", "x0"], at: (x, [top = 0, k = 0, middle = 0]) => top / (1 + Math.exp(-k * (x - middle))) },
  // a·e^(−b·e^(−c·x))
  gompertz: { names: ["a", "b", "c"], at: (x, [a = 0, b = 0, c = 0]) => a * Math.exp(-b * Math.exp(-c * x)) },
};

/** The model's curve at each x. */
export const curveAt = (model: CurveModel, xs: readonly number[], parameters: readonly number[]): number[] => xs.map((x) => model.at(x, parameters));
