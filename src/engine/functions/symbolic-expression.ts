/**
 * A LAMBDA body as an expression DAG for DERIV.TEXT and TAYLOR. Nodes are interned: two nodes are the same
 * expression exactly when they are the same object, so equality, memoised walks and sizes stay linear in
 * the number of distinct subexpressions however much the derivative rules share. Pure.
 */

export type ArithmeticOperator = "+" | "-" | "*" | "/" | "^";
export type ComparisonOperator = "=" | "<>" | "<" | ">" | "<=" | ">=";

interface Interned {
  id: number;
  /** The longest path from this node to a leaf, counted in nodes. */
  depth: number;
}

export type Expr = Interned &
  (
    | { kind: "number"; value: number }
    | { kind: "variable"; name: string }
    | { kind: "constant"; text: string }
    | { kind: "negate"; operand: Expr }
    | { kind: "arithmetic"; operator: ArithmeticOperator; left: Expr; right: Expr }
    | { kind: "comparison"; operator: ComparisonOperator; left: Expr; right: Expr }
    | { kind: "call"; name: string; args: Expr[] }
  );

type Shape = Expr extends infer Node ? (Node extends Expr ? Omit<Node, "id" | "depth"> : never) : never;

/** The interning table: one node per distinct expression. */
export class ExprStore {
  private readonly nodes = new Map<string, Expr>();

  intern(shape: Shape): Expr {
    const key = keyOf(shape);
    const known = this.nodes.get(key);
    if (known) return known;
    const node = { ...shape, id: this.nodes.size, depth: 1 + Math.max(0, ...shapeChildren(shape).map(({ depth }) => depth)) };
    this.nodes.set(key, node);
    return node;
  }

  number = (value: number): Expr => this.intern({ kind: "number", value: Object.is(value, -0) ? 0 : value });
  variable = (name: string): Expr => this.intern({ kind: "variable", name });
  constant = (text: string): Expr => this.intern({ kind: "constant", text });
  negateNode = (operand: Expr): Expr => this.intern({ kind: "negate", operand });
  arithmetic = (operator: ArithmeticOperator, left: Expr, right: Expr): Expr => this.intern({ kind: "arithmetic", operator, left, right });
  comparison = (operator: ComparisonOperator, left: Expr, right: Expr): Expr => this.intern({ kind: "comparison", operator, left, right });
  call = (name: string, args: Expr[]): Expr => this.intern({ kind: "call", name, args });
}

/** A shape's identity: its kind, its own data and its children's ids. */
function keyOf(shape: Shape): string {
  switch (shape.kind) {
    case "number":
      return `n${shape.value}`;
    case "variable":
      return `v${shape.name}`;
    case "constant":
      return `c${shape.text}`;
    case "negate":
      return `-${shape.operand.id}`;
    case "arithmetic":
    case "comparison":
      return `${shape.operator}${shape.left.id},${shape.right.id}`;
    case "call":
      return `f${shape.name}(${shape.args.map(({ id }) => id).join(",")})`;
  }
}

/** A node's children, in order. */
export const childrenOf = (node: Expr): Expr[] => shapeChildren(node);

function shapeChildren(node: Shape): Expr[] {
  switch (node.kind) {
    case "negate":
      return [node.operand];
    case "arithmetic":
    case "comparison":
      return [node.left, node.right];
    case "call":
      return node.args;
    default:
      return [];
  }
}

/** How many nodes the expression has written out as a tree, counted once past `cap` (so a shared DAG cannot overflow). */
export function treeSize(root: Expr, cap: number): number {
  const sizes = new Map<number, number>();
  const sizeOf = (node: Expr): number => {
    const known = sizes.get(node.id);
    if (known !== undefined) return known;
    const size = Math.min(
      cap + 1,
      childrenOf(node).reduce((total, child) => total + sizeOf(child), 1),
    );
    sizes.set(node.id, size);
    return size;
  };
  return sizeOf(root);
}

/** A test of whether `name` (a parameter, case aside) occurs in an expression, remembering every node it has seen. */
export function mentionsOf(name: string): (node: Expr) => boolean {
  return memoizedPerNode((node, visit) => (node.kind === "variable" ? node.name.toUpperCase() === name.toUpperCase() : childrenOf(node).some(visit)));
}

/** A test of every node, `decide` reading its children through `visit`, each node decided once. */
export function memoizedPerNode(decide: (node: Expr, visit: (node: Expr) => boolean) => boolean): (node: Expr) => boolean {
  const seen = new Map<number, boolean>();
  const visit = (node: Expr): boolean => {
    const known = seen.get(node.id);
    if (known !== undefined) return known;
    const answer = decide(node, visit);
    seen.set(node.id, answer);
    return answer;
  };
  return visit;
}
