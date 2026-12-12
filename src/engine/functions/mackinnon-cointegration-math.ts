/**
 * The Engle-Granger statistic's approximate p value and critical values for N = 2 to 6 series (the
 * dependent one and up to five regressors), MacKinnon's response surfaces as statsmodels' `mackinnonp` and
 * `mackinnoncrit` hold them beside the one-series surfaces of mackinnon-math.ts: the p value from MacKinnon
 * (1994) and the critical values from MacKinnon (2010), which has none for a regression without a constant.
 * Each coefficient is written as the paper prints it and scaled as statsmodels scales it.
 */

import { polynomial } from "./hypothesis-tests-math";
import { probabilityOn, surface, type AdfRegression, type PValueSurface } from "./mackinnon-math";

/** The fewest and most series the cointegration surfaces cover. */
export const LEAST_SERIES = 2;
export const MOST_SERIES = 6;

/** Index N − 2 holds the surface for N series. */
const P_VALUE_SURFACES: Readonly<Record<AdfRegression, PValueSurface[]>> = {
  n: [
    surface(-19.62, 1.51, -1.53, [1.9129, 1.3857, 3.5322], [1.5578, 8.558, -2.083, -3.3549]),
    surface(-21.21, 0.86, -2.68, [2.7648, 1.4502, 3.4186], [2.2268, 6.8093, -3.2362, -5.4448]),
    surface(-23.25, 0.88, -3.09, [3.4336, 1.4835, 3.19], [2.7654, 6.4502, -3.0811, -4.4946]),
    surface(-21.63, 1.05, -3.07, [4.0999, 1.5533, 3.59], [3.2684, 6.8051, -2.6778, -3.4972]),
    surface(-25.74, 1.24, -3.77, [4.5388, 1.5344, 2.9807], [3.7268, 7.167, -2.3648, -2.8288]),
  ],
  c: [
    surface(-18.86, 0.92, -2.62, [2.92, 1.5012, 3.9796], [2.1945, 6.4695, -2.9198, -4.2377]),
    surface(-23.48, 0.55, -3.13, [3.4699, 1.4856, 3.164], [2.5893, 4.5168, -3.6529, -5.0074]),
    surface(-28.07, 0.61, -3.47, [3.9673, 1.4777, 2.6315], [3.0387, 4.5452, -3.3666, -4.1921]),
    surface(-25.96, 0.79, -3.78, [4.5509, 1.5338, 2.9545], [3.5049, 5.2098, -2.9158, -3.3468]),
    surface(-23.27, 1, -3.93, [5.1399, 1.6036, 3.4445], [3.9489, 5.8933, -2.5359, -2.721]),
  ],
  ct: [
    surface(-21.15, 0.63, -3.19, [3.6646, 1.5419, 3.6448], [2.85, 5.272, -3.6622, -5.1695]),
    surface(-25.37, 0.71, -3.5, [4.0983, 1.5173, 2.9898], [3.221, 5.255, -3.2685, -4.1501]),
    surface(-26.63, 0.93, -3.65, [4.5844, 1.5338, 2.8796], [3.652, 5.9758, -2.7483, -3.2081]),
    surface(-26.53, 1.19, -3.8, [5.0722, 1.5634, 2.9472], [4.0712, 6.6428, -2.3464, -2.546]),
    surface(-26.18, 1.42, -4.36, [5.53, 1.5914, 3.0392], [4.4735, 7.1757, -2.0681, -2.1196]),
  ],
  ctt: [
    surface(-21.1, 0.79, -3.51, [4.3534, 1.6016, 3.7947], [3.4713, 5.967, -3.2507, -4.2286]),
    surface(-24.33, 1.08, -3.81, [4.7343, 1.5768, 3.2396], [3.8637, 6.7852, -2.6286, -3.1381]),
    surface(-24.03, 1.43, -3.83, [5.214, 1.6077, 3.3449], [4.2736, 7.6199, -2.1534, -2.4026]),
    surface(-24.33, 3.49, -4.12, [5.6481, 1.6274, 3.3455], [4.6679, 8.2618, -1.822, -1.9147]),
    surface(-28.22, 1.92, -4.63, [5.9296, 1.5929, 2.8223], [5.0009, 8.3735, -1.6994, -1.6928]),
  ],
};

/** For N − 2, then the 1%, 5% and 10% levels: β∞, β₁, β₂ and β₃ of β∞ + β₁/T + β₂/T² + β₃/T³. */
const CRITICAL_SURFACES: Readonly<Record<Exclude<AdfRegression, "n">, number[][][]>> = {
  c: [
    [
      [-3.89644, -10.9519, -33.527, 0],
      [-3.33613, -6.1101, -6.823, 0],
      [-3.04445, -4.2412, -2.72, 0],
    ],
    [
      [-4.29374, -14.4354, -33.195, 47.433],
      [-3.74066, -8.5632, -10.852, 27.982],
      [-3.45218, -6.2143, -3.718, 0],
    ],
    [
      [-4.64332, -18.1031, -37.972, 0],
      [-4.096, -11.2349, -11.175, 0],
      [-3.8102, -8.3931, -4.137, 0],
    ],
    [
      [-4.95756, -21.8883, -45.142, 0],
      [-4.41519, -14.0405, -12.575, 0],
      [-4.13157, -10.7417, -3.784, 0],
    ],
    [
      [-5.24568, -25.6688, -57.737, 88.639],
      [-4.70693, -16.9178, -17.492, 60.007],
      [-4.42501, -13.1875, -5.104, 27.877],
    ],
  ],
  ct: [
    [
      [-4.32762, -15.4387, -35.679, 0],
      [-3.78057, -9.5106, -12.074, 0],
      [-3.49631, -7.0815, -7.538, 21.892],
    ],
    [
      [-4.66305, -18.7688, -49.793, 104.244],
      [-4.1189, -11.8922, -19.031, 77.332],
      [-3.83511, -9.0723, -8.504, 35.403],
    ],
    [
      [-4.9694, -22.4694, -52.599, 51.314],
      [-4.42871, -14.5876, -18.228, 39.647],
      [-4.14633, -11.25, -9.873, 54.109],
    ],
    [
      [-5.25276, -26.2183, -59.631, 50.646],
      [-4.71537, -17.3569, -22.66, 91.359],
      [-4.43422, -13.6078, -10.238, 76.781],
    ],
    [
      [-5.51727, -29.976, -75.222, 202.253],
      [-4.98228, -20.305, -25.224, 132.03],
      [-4.70233, -16.1253, -9.836, 94.272],
    ],
  ],
  ctt: [
    [
      [-4.69276, -20.2284, -64.919, 88.884],
      [-4.15387, -13.3114, -28.402, 72.741],
      [-3.87346, -10.4637, -17.408, 66.313],
    ],
    [
      [-4.99071, -23.5873, -76.924, 184.782],
      [-4.45311, -15.7732, -32.316, 122.705],
      [-4.1728, -12.4909, -17.912, 83.285],
    ],
    [
      [-5.2678, -27.2836, -78.971, 137.871],
      [-4.73244, -18.4833, -31.875, 111.817],
      [-4.45268, -14.7199, -17.969, 101.92],
    ],
    [
      [-5.52826, -30.9051, -92.49, 248.096],
      [-4.99491, -21.236, -37.685, 194.208],
      [-4.71587, -17.082, -18.631, 136.672],
    ],
    [
      [-5.77379, -34.701, -105.937, 393.991],
      [-5.24217, -24.2177, -39.153, 232.528],
      [-4.96397, -19.6064, -18.858, 174.919],
    ],
  ],
};

/** The approximate p value of an Engle-Granger statistic over `series` series (LEAST_SERIES..MOST_SERIES). */
export const cointegrationProbability = (statistic: number, regression: AdfRegression, series: number): number => {
  const surfaceForSeries = P_VALUE_SURFACES[regression][series - LEAST_SERIES];
  return surfaceForSeries ? probabilityOn(surfaceForSeries, statistic) : Number.NaN;
};

/** The 1%, 5% and 10% critical values over `observations` rows; null without a constant, as statsmodels gives NaN. */
export function cointegrationCriticalValues(regression: AdfRegression, series: number, observations: number): number[] | null {
  if (regression === "n") return null;
  const levels = CRITICAL_SURFACES[regression][series - LEAST_SERIES] ?? [];
  return levels.map((coefficients) => polynomial(coefficients, 1 / observations));
}
