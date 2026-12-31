/**
 * Adaptive Gauss-Kronrod quadrature (the 7-point Gauss rule inside the 15-point Kronrod rule, as
 * QUADPACK's QAG uses): an interval whose two estimates disagree by more than its share of the
 * tolerance is halved, until the pieces agree or the budget of intervals runs out.
 */

// QUADPACK's nodes and weights; the Gauss nodes are the odd-indexed Kronrod ones, the centre last.
export const KRONROD_NODES = [
  0.9914553711208126, 0.9491079123427585, 0.8648644233597691, 0.7415311855993945, 0.5860872354676911, 0.4058451513773972, 0.20778495500789848, 0,
];
export const KRONROD_WEIGHTS = [
  0.022935322010529224, 0.06309209262997856, 0.10479001032225019, 0.14065325971552592, 0.1690047266392679, 0.19035057806478542, 0.20443294007529889,
  0.20948214108472782,
];
export const GAUSS_WEIGHTS = [0.1294849661688697, 0.27970539148927664, 0.3818300505051189, 0.4179591836734694];
// QUADPACK's QK21, the 10-point Gauss rule inside the 21-point Kronrod rule, laid out as above; the centre is no Gauss node.
export const KRONROD_21_NODES = [
  0.9956571630258081, 0.9739065285171717, 0.9301574913557082, 0.8650633666889845, 0.7808177265864169, 0.6794095682990244, 0.5627571346686047,
  0.4333953941292472, 0.2943928627014602, 0.14887433898163122, 0,
];
export const KRONROD_21_WEIGHTS = [
  0.011694638867371874, 0.032558162307964725, 0.054755896574351995, 0.07503967481091996, 0.0931254545836976, 0.10938715880229764, 0.12349197626206584,
  0.13470921731147334, 0.14277593857706009, 0.14773910490133849, 0.1494455540029169,
];
export const GAUSS_10_WEIGHTS = [0.06667134430868814, 0.1494513491505806, 0.21908636251598204, 0.26926671930999635, 0.29552422471475287];
const MAX_INTERVALS = 4000;
// QUADPACK's 50·epmach: two rules closer than this, relative to the piece, differ by rounding alone,
// which halving shrinks no faster than the piece's share of the tolerance.
const ROUNDOFF = 50 * Number.EPSILON;
// A piece halved this often is below a double's resolution of its start; the cap bounds the stack.
const MAX_HALVINGS = 60;

interface Estimate {
  kronrod: number;
  gauss: number;
}

// Halved before they are added where the sum or difference of ends near the largest double would overflow.
const midpointOf = (low: number, high: number): number => (Number.isFinite(low + high) ? (low + high) / 2 : low / 2 + high / 2);
const halfWidthOf = (low: number, high: number): number => (Number.isFinite(high - low) ? (high - low) / 2 : high / 2 - low / 2);

/** Both rules over [low, high]. */
function rules(f: (x: number) => number, low: number, high: number): Estimate {
  const [centre, half] = [midpointOf(low, high), halfWidthOf(low, high)];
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
  /** Two rules this close, relative to the piece, are taken to differ by the integrand's rounding alone. */
  roundoff: number;
}

interface Piece extends Estimate {
  low: number;
  high: number;
}

const piece = (f: (x: number) => number, low: number, high: number): Piece => ({ low, high, ...rules(f, low, high) });

const settled = ({ kronrod, gauss }: Piece, tolerance: number, roundoff: number): boolean =>
  Math.abs(kronrod - gauss) <= Math.max(tolerance, roundoff * Math.abs(kronrod)) || !Number.isFinite(kronrod);

/** The integral over a piece to within `tolerance`, halving it where its two rules disagree. */
function adaptive(f: (x: number) => number, start: Piece, tolerance: number, budget: Budget, halvings = 0): number {
  budget.intervals += 1;
  if (settled(start, tolerance, budget.roundoff) || budget.intervals >= MAX_INTERVALS || halvings >= MAX_HALVINGS) return start.kronrod;
  const { low, high } = start;
  const middle = midpointOf(low, high);
  const halve = (from: number, to: number): number => adaptive(f, piece(f, from, to), tolerance / 2, budget, halvings + 1);
  return halve(low, middle) + halve(middle, high);
}

/** ∫ f over the pieces between consecutive `breaks`, to a relative error near `relative` of the
 *  whole: the tolerance is set from a first estimate of every piece, so a piece holding next to
 *  nothing is not refined for its own sake. `roundoff` is the integrand's own rounding relative to
 *  its value, past which halving cannot settle a piece: an integrand rounded more coarsely than
 *  QUADPACK's default would otherwise spend the budget on its noise. */
export function integrate(f: (x: number) => number, breaks: readonly number[], relative: number, roundoff = ROUNDOFF): number {
  const { pieces, tolerance } = firstPieces(f, breaks, relative);
  const budget: Budget = { intervals: 0, roundoff };
  return pieces.reduce((sum, start) => sum + adaptive(f, start, tolerance, budget), 0);
}

/** Each piece's first estimate, and the tolerance each is given from them. */
function firstPieces(f: (x: number) => number, breaks: readonly number[], relative: number): { pieces: Piece[]; tolerance: number } {
  const pieces = breaks.slice(1).map((high, index) => piece(f, breaks[index] ?? high, high));
  const first = pieces.reduce((sum, { kronrod }) => sum + Math.abs(kronrod), 0);
  return { pieces, tolerance: (relative * first) / Math.max(1, pieces.length) };
}

/** A piece of `integrateWidestFirst`'s tree: its share of the tolerance, its depth, and its halves once halved. */
interface Node extends Piece {
  tolerance: number;
  halvings: number;
  halves?: readonly [Node, Node];
}

const disagreement = ({ kronrod, gauss }: Piece): number => Math.abs(kronrod - gauss);
const isOpen = (node: Node, roundoff: number): boolean => !settled(node, node.tolerance, roundoff) && node.halvings < MAX_HALVINGS;

/** The node whose rules disagree most, taken out of `nodes`. */
function takeWidest(nodes: Node[]): Node | undefined {
  const index = nodes.reduce((widest, node, i) => (disagreement(node) > disagreement(nodes[widest] ?? node) ? i : widest), 0);
  return nodes.splice(index, 1)[0];
}

function halvesOf(f: (x: number) => number, node: Node): readonly [Node, Node] {
  const middle = midpointOf(node.low, node.high);
  const half = (from: number, to: number): Node => ({ ...piece(f, from, to), tolerance: node.tolerance / 2, halvings: node.halvings + 1 });
  return [half(node.low, middle), half(middle, node.high)];
}

/** Halves the open node whose rules disagree most, and so on, until none is open or the budget is spent. */
function refineWidest(f: (x: number) => number, open: Node[], charged: number, roundoff: number): void {
  // A loop, not recursion: the budget allows far more halvings in all than MAX_HALVINGS bounds on one path.
  let intervals = charged;
  while (intervals < MAX_INTERVALS) {
    const node = takeWidest(open);
    if (node === undefined) return;
    node.halves = halvesOf(f, node);
    open.push(...node.halves.filter((half) => isOpen(half, roundoff)));
    intervals += node.halves.length;
  }
}

const sumOf = (node: Node): number => (node.halves === undefined ? node.kronrod : sumOf(node.halves[0]) + sumOf(node.halves[1]));

/** `integrate`, but the piece whose rules disagree most is halved first. Depth first, an integrand whose rounding no
 *  halving settles can spend the whole budget on the first pieces and leave the rest at their first estimate. The
 *  tree is summed in `integrate`'s order, so where the whole tree, every first piece counted, fits in the budget the
 *  answers agree bit for bit; past it they can differ, as the budget is charged in a different order. */
export function integrateWidestFirst(f: (x: number) => number, breaks: readonly number[], relative: number, roundoff = ROUNDOFF): number {
  const { pieces, tolerance } = firstPieces(f, breaks, relative);
  const roots: Node[] = pieces.map((start) => ({ ...start, tolerance, halvings: 0 }));
  refineWidest(
    f,
    roots.filter((node) => isOpen(node, roundoff)),
    roots.length,
    roundoff,
  );
  return roots.reduce((sum, node) => sum + sumOf(node), 0);
}
