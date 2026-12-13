// numpy's legacy draws that rest on the standard exponential: gamma, beta, weibull and exponential, as
// `RandomState` makes them (numpy 2.5.2, `legacy-distributions.c`), each taking its doubles and normals from
// the one stream a simulation shares between inputs.

/** What these draws take from the stream: a double in [0, 1) and the legacy normal with its kept value. */
export interface FamilyStream {
  double: () => number;
  gauss: () => number;
}

/** Marsaglia and Tsang's constants, as numpy writes them. */
const [THIRD, SQUEEZE, HALF] = [1 / 3, 0.0331, 0.5];
const MARSAGLIA_SCALE = 9;

/** `legacy_standard_exponential`: -log(1 - U), U in [0, 1). */
export const standardExponential = (stream: FamilyStream): number => -Math.log(1 - stream.double());

/** `legacy_standard_gamma` below shape 1: Johnk-style rejection on a double and an exponential. */
function smallShapeGamma(stream: FamilyStream, shape: number): number {
  for (;;) {
    const u = stream.double();
    const v = standardExponential(stream);
    if (u <= 1 - shape) {
      const x = Math.pow(u, 1 / shape);
      if (x <= v) return x;
    } else {
      const y = -Math.log((1 - u) / shape);
      const x = Math.pow(1 - shape + shape * y, 1 / shape);
      if (x <= v + y) return x;
    }
  }
}

/** A legacy normal x with 1 + c·x above 0, drawn again until it is. */
function positiveCube(stream: FamilyStream, c: number): [number, number] {
  for (;;) {
    const x = stream.gauss();
    const v = 1 + c * x;
    if (v > 0) return [x, v * v * v];
  }
}

/** `legacy_standard_gamma` from shape 1 up: Marsaglia and Tsang's squeeze, then its log test. */
function largeShapeGamma(stream: FamilyStream, shape: number): number {
  const b = shape - THIRD;
  const c = 1 / Math.sqrt(MARSAGLIA_SCALE * b);
  for (;;) {
    const [x, v] = positiveCube(stream, c);
    const u = stream.double();
    if (u < 1 - SQUEEZE * (x * x) * (x * x)) return b * v;
    if (Math.log(u) < HALF * x * x + b * (1 - v + Math.log(v))) return b * v;
  }
}

/** `legacy_standard_gamma`: an exponential at shape 1, 0 at shape 0 without a draw. */
export function standardGamma(stream: FamilyStream, shape: number): number {
  if (shape === 1) return standardExponential(stream);
  if (shape === 0) return 0;
  return shape < 1 ? smallShapeGamma(stream, shape) : largeShapeGamma(stream, shape);
}

/** Johnk's ratio when X + Y underflows to 0, taken in logs as numpy does. */
function johnkInLogs(u: number, v: number, a: number, b: number): number {
  const [logX, logY] = [Math.log(u) / a, Math.log(v) / b];
  const logM = Math.max(logX, logY);
  const [x, y] = [logX - logM, logY - logM];
  return Math.exp(x - Math.log(Math.exp(x) + Math.exp(y)));
}

/** `legacy_beta` with a and b at most 1: Johnk's algorithm. */
function johnkBeta(stream: FamilyStream, a: number, b: number): number {
  for (;;) {
    const u = stream.double();
    const v = stream.double();
    const x = Math.pow(u, 1 / a);
    const y = Math.pow(v, 1 / b);
    if (x + y <= 1) return x + y > 0 ? x / (x + y) : johnkInLogs(u, v, a, b);
  }
}

/** `legacy_beta`: Johnk's algorithm when a and b are at most 1, else the ratio of two gammas. */
export function betaDraw(stream: FamilyStream, a: number, b: number): number {
  if (a <= 1 && b <= 1) return johnkBeta(stream, a, b);
  const ga = standardGamma(stream, a);
  const gb = standardGamma(stream, b);
  return ga / (ga + gb);
}

/** `legacy_weibull`: 0 at shape 0 without a draw. */
export const weibullDraw = (stream: FamilyStream, c: number): number => (c === 0 ? 0 : Math.pow(standardExponential(stream), 1 / c));
