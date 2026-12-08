/**
 * Adaptive Gauss-Kronrod quadrature (the 7-point Gauss rule inside the 15-point Kronrod rule, as
 * QUADPACK's QAG uses): an interval whose two estimates disagree by more than its share of the
 * tolerance is halved, until the pieces agree or the budget of intervals runs out.
 */

// QUADPACK's nodes and weights; the Gauss nodes are the odd-indexed Kronrod ones, the centre last.
const KRONROD_NODES = [
  0.991455371120812639, 0.949107912342758525, 0.864864423359769073, 0.74153118559939444, 0.58608723546769113, 0.405845151377397167, 0.207784955007898468, 0,
];
const KRONROD_WEIGHTS = [
  0.022935322010529225, 0.063092092629978553, 0.104790010322250184, 0.140653259715525919, 0.169004726639267903, 0.19035057806478541, 0.204432940075298892,
  0.209482141084727828,
];
const GAUSS_WEIGHTS = [0.129484966168869693, 0.279705391489276668, 0.381830050505118945, 0.417959183673469388];
const MAX_INTERVALS = 4000;

interface Estimate {
  kronrod: number;
  gauss: number;
}

/** Both rules over [low, high]. */
function rules(f: (x: number) => number, low: number, high: number): Estimate {
  const [centre, half] = [(low + high) / 2, (high - low) / 2];
  return KRONROD_NODES.reduce<Estimate>(
    (sum, node, index) => {
      const values = node === 0 ? f(centre) : f(centre - half * node) + f(centre + half * node);
      const gaussWeight = index % 2 === 1 ? (GAUSS_WEIGHTS[(index - 1) / 2] ?? 0) : 0;
      return { kronrod: sum.kronrod + (KRONROD_WEIGHTS[index] ?? 0) * values * half, gauss: sum.gauss + gaussWeight * values * half };
    },
    { kronrod: 0, gauss: 0 },
  );
}

interface Budget {
  intervals: number;
}

interface Piece extends Estimate {
  low: number;
  high: number;
}

const piece = (f: (x: number) => number, low: number, high: number): Piece => ({ low, high, ...rules(f, low, high) });

/** The integral over a piece to within `tolerance`, halving it where its two rules disagree. */
function adaptive(f: (x: number) => number, { low, high, kronrod, gauss }: Piece, tolerance: number, budget: Budget): number {
  budget.intervals += 1;
  if (Math.abs(kronrod - gauss) <= tolerance || budget.intervals >= MAX_INTERVALS || !Number.isFinite(kronrod)) return kronrod;
  const middle = (low + high) / 2;
  return adaptive(f, piece(f, low, middle), tolerance / 2, budget) + adaptive(f, piece(f, middle, high), tolerance / 2, budget);
}

/** ∫ f over the pieces between consecutive `breaks`, to a relative error near `relative` of the
 *  whole: the tolerance is set from a first estimate of every piece, so a piece holding next to
 *  nothing is not refined for its own sake. */
export function integrate(f: (x: number) => number, breaks: readonly number[], relative: number): number {
  const pieces = breaks.slice(1).map((high, index) => piece(f, breaks[index] ?? high, high));
  const first = pieces.reduce((sum, { kronrod }) => sum + Math.abs(kronrod), 0);
  const tolerance = (relative * first) / Math.max(1, pieces.length);
  const budget: Budget = { intervals: 0 };
  return pieces.reduce((sum, start) => sum + adaptive(f, start, tolerance, budget), 0);
}
