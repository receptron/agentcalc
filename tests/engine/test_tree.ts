// TREE and TREE.PREDICT against scikit-learn 1.10's DecisionTreeClassifier / DecisionTreeRegressor (fixtures/tree-reference.json,
// from tests/tools/generate_tree_reference.py): the whole fitted tree node for node, the importances and the predictions; then
// the formulas' parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { field, isMatrix as isNumberRows, isNumbers } from "./fixtureGuards.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { featureImportances, fitTree, leafOf, LEAF, MAX_SPLIT_WORK, toFloat32, type TreeNode, type TreeOptions } from "../../src/engine/functions/tree-math.ts";
import { TREE_CRITERIA, type TreeCriterion } from "../../src/engine/functions/tree-criterion-math.ts";
import { simultaneousSort } from "../../src/engine/functions/tree-sort-math.ts";
import { treePrediction, treeTable, type FittedTree } from "../../src/engine/functions/tree-table-math.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_TEXT_LENGTH } from "../../src/engine/textLengthCap.ts";
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";

type Label = number | string;

interface TreeArrays {
  left: number[];
  right: number[];
  feature: number[];
  threshold: (number | null)[];
  samples: number[];
  impurity: number[];
  value: number[][];
  depth: number[];
}

interface TreeCase {
  name: string;
  x: number[][];
  y: Label[];
  criterion: string;
  maxDepth: number | null;
  minLeaf: number;
  seed: number;
  newX: number[][];
  tree: TreeArrays;
  importances: number[];
  predict: Label[];
  proba: number[][] | null;
  apply: number[];
}

const isLabels = (value: unknown): value is Label[] => Array.isArray(value) && value.every((item) => typeof item === "number" || typeof item === "string");
const isThresholds = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((item) => item === null || typeof item === "number");

const isTreeArrays = (value: unknown): value is TreeArrays =>
  typeof value === "object" &&
  value !== null &&
  ["left", "right", "feature", "samples", "impurity", "depth"].every((key) => isNumbers(field(value, key))) &&
  isThresholds(field(value, "threshold")) &&
  isNumberRows(field(value, "value"));

const isTreeCase = (value: unknown): value is TreeCase =>
  typeof value === "object" &&
  value !== null &&
  typeof field(value, "name") === "string" &&
  isNumberRows(field(value, "x")) &&
  isLabels(field(value, "y")) &&
  typeof field(value, "criterion") === "string" &&
  (field(value, "maxDepth") === null || typeof field(value, "maxDepth") === "number") &&
  typeof field(value, "minLeaf") === "number" &&
  typeof field(value, "seed") === "number" &&
  isNumberRows(field(value, "newX")) &&
  isTreeArrays(field(value, "tree")) &&
  isNumbers(field(value, "importances")) &&
  isLabels(field(value, "predict")) &&
  (field(value, "proba") === null || isNumberRows(field(value, "proba"))) &&
  isNumbers(field(value, "apply"));

const CASES = referenceCases("tree-reference.json", isTreeCase);

const isCriterion = (value: string): value is TreeCriterion => TREE_CRITERIA.some((each) => each === value);
const criterionOf = (name: string): TreeCriterion => {
  const known = name === "friedman_mse" ? "squared_error" : name;
  assert.ok(isCriterion(known), name);
  return known;
};

/** The classes in sklearn's np.unique order (numbers, or lowercase text, so SORT's order too). */
const classesOf = (labels: readonly Label[]): Label[] =>
  [...new Set(labels)].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b))));

function fitted(testCase: TreeCase): { nodes: TreeNode[]; classes: Label[] } {
  const criterion = criterionOf(testCase.criterion);
  const classifying = criterion !== "squared_error";
  const classes = classifying ? classesOf(testCase.y) : [];
  const y = testCase.y.map((label) => (classifying ? classes.indexOf(label) : Number(label)));
  const minLeaf = testCase.minLeaf < 1 ? Math.ceil(testCase.minLeaf * testCase.y.length) : testCase.minLeaf;
  const x = testCase.x.map((row) => row.map(toFloat32));
  const options = { criterion, maxDepth: testCase.maxDepth ?? Infinity, minLeaf, seed: testCase.seed };
  return { nodes: fitTree({ x, y, width: classifying ? classes.length : 1 }, options) ?? [], classes };
}

describe("TREE's fitted tree against scikit-learn 1.10", () => {
  CASES.forEach((testCase) => {
    it(testCase.name, () => {
      const { nodes } = fitted(testCase);
      const tree = testCase.tree;
      assert.deepEqual(
        nodes.map((node) => [node.left, node.right, node.feature, node.feature === LEAF ? null : node.threshold, node.samples, node.depth]),
        tree.left.map((left, at) => [left, tree.right[at], tree.feature[at], tree.threshold[at], tree.samples[at], tree.depth[at]]),
      );
      assert.deepEqual(
        nodes.map((node) => node.impurity),
        tree.impurity,
      );
      assert.deepEqual(
        nodes.map((node) => node.value),
        tree.value,
      );
      assert.deepEqual(featureImportances(nodes, testCase.x[0]?.length ?? 0), testCase.importances);
      assert.deepEqual(
        testCase.newX.map((point) => leafOf(nodes, point.map(toFloat32))),
        testCase.apply,
      );
    });
  });
});

interface SortCase {
  values: number[];
  indices: number[];
}

const isSortCase = (value: unknown): value is SortCase =>
  typeof value === "object" && value !== null && isNumbers(field(value, "values")) && isNumbers(field(value, "indices"));

describe("scikit-learn's simultaneous sort", () => {
  // The cases include McIlroy adversaries that drive scikit-learn's introsort past its depth limit into heapsort.
  referenceCases("tree-sort-reference.json", isSortCase).forEach((sortCase, at) => {
    it(`leaves case ${at}'s indices in scikit-learn's order`, () => {
      const values = [...sortCase.values];
      const indices = values.map((_, index) => index);
      simultaneousSort(values, indices, 0, values.length);
      assert.deepEqual(indices, sortCase.indices);
      assert.deepEqual(
        values,
        [...sortCase.values].sort((a, b) => a - b),
      );
    });
  });
});

const A_CODE = 65;
const column = (index: number): string => String.fromCodePoint(A_CODE + index);

/** The case's data on a sheet (x, then y, then new x, each from row 1) and the spill of `call(x, y, new_x)` beside it, to its last filled row. */
function spillOf(testCase: TreeCase, call: (x: string, y: string, newX: string) => string): CellValue[][] {
  const width = testCase.x[0]?.length ?? 0;
  const height = Math.max(testCase.x.length, testCase.newX.length);
  const formulaColumn = 2 * width + 2;
  const data = Array.from({ length: height }, (_, row): { v: StoredCellValue }[] => {
    const cells: StoredCellValue[] = [
      ...(testCase.x[row] ?? new Array<string>(width).fill("")),
      testCase.y[row] ?? "",
      ...(testCase.newX[row] ?? new Array<string>(width).fill("")),
    ];
    return [
      ...cells,
      "",
      row === 0 ? call(range(0, width, testCase.x.length), range(width, 1, testCase.x.length), range(width + 1, width, testCase.newX.length)) : "",
    ].map((v) => ({ v }));
  });
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  const spill = (sheet?.data ?? []).map((row) => row.slice(formulaColumn));
  const filled = spill.map((row) => row.some((cell) => cell !== ""));
  return spill.slice(0, filled.lastIndexOf(true) + 1);
}

const range = (from: number, width: number, rows: number): string => `${column(from)}1:${column(from + width - 1)}${rows}`;

/** The settings arguments of a case after the data: max_depth, min_leaf, criterion. */
const settingsOf = (testCase: TreeCase): string =>
  [testCase.maxDepth === null ? "" : String(testCase.maxDepth), String(testCase.minLeaf), `"${testCase.criterion}"`].join(",");

const treeFormula = (testCase: TreeCase, part: string) => (x: string, y: string) => `=TREE(${x},${y},${settingsOf(testCase)},"${part}",${testCase.seed})`;
const predictFormula = (testCase: TreeCase, output: string) => (x: string, y: string, newX: string) =>
  `=TREE.PREDICT(${x},${y},${newX},${settingsOf(testCase)},"${output}",${testCase.seed})`;

/** The fixture's prediction at each node: the first class of largest share, or the mean. */
function nodePrediction(testCase: TreeCase, node: number): Label {
  const value = testCase.tree.value[node] ?? [];
  if (testCase.proba === null) return value[0] ?? Number.NaN;
  const best = value.reduce((top, share, at) => (share > (value[top] ?? -Infinity) ? at : top), 0);
  return classesOf(testCase.y)[best] ?? Number.NaN;
}

/** Each leaf's rule from the fixture's arrays, walked from the root. */
function expectedRules(testCase: TreeCase): Map<number, string> {
  const tree = testCase.tree;
  const paths = new Map<number, string[]>([[0, []]]);
  const rules = new Map<number, string>();
  tree.left.forEach((left, node) => {
    const path = paths.get(node) ?? [];
    const name = `x${(tree.feature[node] ?? 0) + 1}`;
    if (left === LEAF) rules.set(node, path.length === 0 ? "TRUE" : path.join(" AND "));
    else {
      paths.set(left, [...path, `${name} <= ${String(tree.threshold[node])}`]);
      paths.set(tree.right[node] ?? 0, [...path, `${name} > ${String(tree.threshold[node])}`]);
    }
  });
  return rules;
}

describe("TREE's parts against scikit-learn 1.10", () => {
  CASES.forEach((testCase) => {
    it(testCase.name, () => {
      const tree = testCase.tree;
      const nodes = spillOf(testCase, treeFormula(testCase, "nodes"));
      assert.deepEqual(nodes[0], ["node", "depth", "feature", "threshold", "left", "right", "samples", "impurity", "prediction"]);
      assert.deepEqual(
        nodes.slice(1),
        tree.left.map((left, at) => {
          const split = left === LEAF ? ["", ""] : [`x${(tree.feature[at] ?? 0) + 1}`, tree.threshold[at]];
          return [at, tree.depth[at], ...split, left, tree.right[at], tree.samples[at], tree.impurity[at], nodePrediction(testCase, at)];
        }),
      );
      const rules = expectedRules(testCase);
      assert.deepEqual(
        spillOf(testCase, treeFormula(testCase, "rules")).slice(1),
        [...rules].map(([leaf, rule]) => [leaf, rule, tree.samples[leaf], tree.impurity[leaf], nodePrediction(testCase, leaf)]),
      );
      assert.deepEqual(
        spillOf(testCase, treeFormula(testCase, "importance")).slice(1),
        testCase.importances.map((importance, at) => [`x${at + 1}`, importance]),
      );
    });
  });
});

describe("TREE.PREDICT against scikit-learn 1.10", () => {
  CASES.forEach((testCase) => {
    it(testCase.name, () => {
      assert.deepEqual(
        spillOf(testCase, predictFormula(testCase, "predict")),
        testCase.predict.map((label) => [label]),
      );
      assert.deepEqual(
        spillOf(testCase, predictFormula(testCase, "leaf")),
        testCase.apply.map((leaf) => [leaf]),
      );
      const proba = spillOf(testCase, predictFormula(testCase, "proba"));
      if (testCase.proba === null) assert.deepEqual(proba, [["#VALUE!"]]);
      else assert.deepEqual(proba, [classesOf(testCase.y), ...testCase.proba]);
    });
  });
});

const TRAINING: StoredCellValue[][] = [
  [1, 5, "a"],
  [2, 4, "a"],
  [3, 3, "b"],
  [4, 2, "b"],
  [5, "", "a"],
  [6, 1, "b"],
];
// A chain this long splits once per row, and its deepest rules pass a cell's 32,767 characters.
const CHAIN_ROWS = 2500;
// Each row its own class: a full tree holds more shares than a fit is allowed, and with min_leaf 2 the charge, rounded down, is one share below the budget.
const MANY_CLASSES = 4097;
// The deepest max_depth whose most nodes, times MANY_CLASSES, stay within the budget.
const BUDGET_DEPTH = 11;
// A spine of conditions `x1 <= 5`, seven characters each with five between, is exactly a cell's 32,767 characters long.
const LIMIT_SPINE_DEPTH = 2731;
const SPINE_THRESHOLD = 5;
// One character longer as a condition: `x1 <= 10`.
const LONGER_THRESHOLD = 10;
// A side whose square is the sheet's cell limit.
const SHEET_SIDE = 1024;
// The fewest leaves, nodes and features whose tables, header included, pass the sheet's cells.
const RULE_LEAVES_PAST_SHEET = 209_715;
const NODES_PAST_SHEET = 116_509;
const FEATURES_PAST_SHEET = 524_288;
const answer = (formula: string, rows: StoredCellValue[][] = TRAINING): CellValue[][] => spilledBeside(formula, rows);

describe("TREE and TREE.PREDICT as formulas", () => {
  // scikit-learn's DecisionTreeClassifier(random_state=0) on the same five rows splits on the second column at 3.5: both
  // columns separate the classes, and its seeded draw examines the second first, and a later feature replaces it only when strictly better.
  it("leaves out a row with a blank cell and predicts at the known x when new_x is left out", () => {
    assert.deepEqual(answer("=TREE.PREDICT(A1:B6,C1:C6)"), [["a"], ["a"], ["b"], ["b"], ["b"]]);
    assert.deepEqual(answer("=TREE(A1:B6,C1:C6)"), [
      ["leaf", "rule", "samples", "impurity", "prediction"],
      [1, "x2 <= 3.5", 3, 0, "b"],
      [2, "x2 > 3.5", 2, 0, "a"],
    ]);
  });

  it("spills a row when known_y is a row, with new_x a column per point", () => {
    const rows: StoredCellValue[][] = [
      [1, 2, 3, 4],
      [0, 0, 1, 1],
      [1.2, 3.8, 3.2, ""],
    ];
    assert.deepEqual(answer("=TREE.PREDICT(A1:D1,A2:D2,A3:B3)", rows), [[0, 1]]);
    assert.deepEqual(answer('=TREE.PREDICT(A1:D1,A2:D2,A3:B3,,,,"leaf")', rows), [[1, 2]]);
    assert.deepEqual(answer('=TREE.PREDICT(A1:D1,A2:D2,A3:C3,,,,"proba")', rows), [
      [0, 1],
      [1, 0],
      [0, 1],
      [0, 1],
    ]);
  });

  it("fits a classifier over numeric labels when the criterion is left out, so an even node predicts its first class", () => {
    const rows: StoredCellValue[][] = [
      [1, 0],
      [1, 1],
    ];
    assert.deepEqual(answer("=TREE.PREDICT(A1:A2,B1:B2)", rows), [[0], [0]]);
    assert.deepEqual(answer('=TREE.PREDICT(A1:A2,B1:B2,,,,"squared_error")', rows), [[0.5], [0.5]]);
  });
});

describe("TREE's defaults and class names", () => {
  it("takes gini and seed 0 when left out", () => {
    const rows: StoredCellValue[][] = [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ];
    const root = (settings: string): CellValue[] | undefined => answer(`=TREE(A1:C2,D1:D2,${settings},"nodes")`, rows)[1];
    assert.deepEqual(root(",,"), [0, 0, "x2", 0.5, 1, 2, 2, 0.5, 0]);
    assert.deepEqual(root(',,"gini"'), root(",,"));
    assert.deepEqual(root(',,"entropy"')?.[7], 1);
    assert.deepEqual(answer('=TREE(A1:C2,D1:D2,,,,"nodes",1)', rows)[1]?.[2], "x1");
  });

  it("names classes as SORT does: text matched without case, numbers before text", () => {
    const rows: StoredCellValue[][] = [
      [1, "b"],
      [1, "A"],
      [1, "a"],
      [1, 2],
    ];
    assert.deepEqual(answer('=TREE.PREDICT(A1:A4,B1:B4,A1,,,,"proba")', rows), [
      [2, "a", "b"],
      [0.25, 0.5, 0.25],
    ]);
  });

  it("rounds the known x to float32 when it predicts at them", () => {
    // The second value lies on the threshold, and float32 rounds it up past it, as scikit-learn's cast does.
    const rows: StoredCellValue[][] = [
      [4 + 2 ** -21, 0],
      [4 + 3 * 2 ** -22, 1],
    ];
    assert.deepEqual(answer("=TREE.PREDICT(A1:A2,B1:B2)", rows), [[0], [1]]);
  });

  it("answers a one-node tree for one class, with probability 1", () => {
    const rows: StoredCellValue[][] = [
      [1, "z"],
      [2, "z"],
    ];
    assert.deepEqual(answer("=TREE(A1:A2,B1:B2)", rows), [
      ["leaf", "rule", "samples", "impurity", "prediction"],
      [0, "TRUE", 2, 0, "z"],
    ]);
    assert.deepEqual(answer('=TREE.PREDICT(A1:A2,B1:B2,,,,,"proba")', rows), [["z"], [1], [1]]);
    assert.deepEqual(answer('=TREE(A1:A2,B1:B2,,,,"importance")', rows), [
      ["feature", "importance"],
      ["x1", 0],
    ]);
  });
});

describe("TREE's and TREE.PREDICT's refusals", () => {
  it("refuses arguments outside their ranges", () => {
    const refusals: [string, string][] = [
      ['=TREE(A1:B6,C1:C6,,,"gin")', "#VALUE!"],
      ['=TREE(A1:B6,C1:C6,,,,"leaves")', "#VALUE!"],
      ["=TREE(A1:B6,C1:C6,0)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,1.5)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,0)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,1.5)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,,,,-1)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,,,,4294967296)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,,,,0.5)", "#NUM!"],
      ['=TREE(A1:B6,C1:C6,,,"squared_error")', "#VALUE!"],
      ['=TREE.PREDICT(A1:B6,A1:A6,,,,"squared_error","proba")', "#VALUE!"],
      ['=TREE.PREDICT(A1:B6,C1:C6,,0,,,"nodes")', "#VALUE!"],
      ["=TREE.PREDICT(A1:B6,C1:C6,A1:A2,0)", "#NUM!"],
      ['=TREE(A1:B6,C1:C3,,,,"leaves")', "#VALUE!"],
      ['=TREE(A1:B6,C1:C3,,,"gin")', "#REF!"],
      ['=TREE({"";""},{1;2},,,"gin")', "#NUM!"],
      ["=TREE(A1:B6,C1:C6,1/0,0)", "#DIV/0!"],
      ["=TREE(A1:B6,C1:C6,0,1/0)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,0,,,1/0)", "#NUM!"],
      ["=TREE(A1:B6,C1:C6,,1/0,,,-1)", "#DIV/0!"],
      ['=TREE({1;1E+39},{"a";"b"},,,"squared_error")', "#NUM!"],
      ['=TREE.PREDICT(A1:B6,A1:A6,A1:A2,,,"squared_error","proba")', "#REF!"],
      ["=TREE({1;1E+39},{1;2},,,,,1/0)", "#DIV/0!"],
      ['=TREE.PREDICT({1;2},{1;2;3},,,,"gini","nodes")', "#VALUE!"],
      ["=TREE.PREDICT(A1:B6,C1:C6,A1:A2)", "#REF!"],
      ["=TREE(A1:B6,C1:C3)", "#REF!"],
      ["=TREE({1;1E+39},{1;2})", "#NUM!"],
      ["=TREE.PREDICT({1;2},{1;2},{1E+39})", "#NUM!"],
      ['=TREE({"";""},{1;2})', "#NUM!"],
      ['=TREE({1;2},{1E+200;2},,,"squared_error")', "#NUM!"],
      ['=TREE({1;2},{"a";"b"},0,,"gin")', "#VALUE!"],
      ['=TREE({1;2},{"a";"b"},0,,,"leaves")', "#VALUE!"],
    ];
    refusals.forEach(([formula, error]) => assert.deepEqual(answer(formula), [[error]], formula));
  });

  it("reads a share below 1 as min_leaf of the rows kept, rounded up, and takes a seed up to 2^32 − 1", () => {
    assert.deepEqual(answer("=TREE(A1:B6,C1:C6,,0.4)"), answer("=TREE(A1:B6,C1:C6,,2)"));
    assert.deepEqual(answer("=TREE(A1:B6,C1:C6,,0.41)"), answer("=TREE(A1:B6,C1:C6,,3)"));
    assert.equal(answer("=TREE(A1:B6,C1:C6,,0.41)").length, 2);
    assert.deepEqual(answer("=TREE(A1:B6,C1:C6,,,,,4294967295)").length, 3);
  });

  it("reads friedman_mse as squared_error and log_loss as entropy", () => {
    assert.deepEqual(answer('=TREE(A1:A6,B1:B6,,,"friedman_mse","nodes")'), answer('=TREE(A1:A6,B1:B6,,,"squared_error","nodes")'));
    assert.deepEqual(answer('=TREE(A1:B6,C1:C6,,,"log_loss","nodes")'), answer('=TREE(A1:B6,C1:C6,,,"ENTROPY","nodes")'));
  });
});

describe("TREE's limits", () => {
  it("answers #VALUE! for a rule past a cell's length, without building the longer ones", () => {
    const rows: StoredCellValue[][] = Array.from({ length: CHAIN_ROWS }, (_, row) => [row, row % 2]);
    assert.deepEqual(answer(`=TREE(A1:A${CHAIN_ROWS},B1:B${CHAIN_ROWS})`, rows), [["#VALUE!"]]);
    assert.equal(answer(`=TREE(A1:A${CHAIN_ROWS},B1:B${CHAIN_ROWS},,,,"nodes")`, rows).length, 2 * CHAIN_ROWS);
  });

  it("answers #NUM! when the classes' shares at the most nodes the settings allow would pass what a fit holds", () => {
    const rows: StoredCellValue[][] = Array.from({ length: MANY_CLASSES }, (_, row) => [0, row]);
    const formulaWith = (settings: string): string => `=TREE(A1:A${MANY_CLASSES},B1:B${MANY_CLASSES},${settings},,"importance")`;
    const oneNode = [
      ["feature", "importance"],
      ["x1", 0],
    ];
    assert.deepEqual(answer(formulaWith(","), rows), [["#NUM!"]]);
    assert.deepEqual(answer(formulaWith("1,"), rows), oneNode);
    assert.deepEqual(answer(formulaWith(",2"), rows), oneNode);
    assert.deepEqual(answer(formulaWith(`${BUDGET_DEPTH},`), rows), oneNode);
    assert.deepEqual(answer(formulaWith(`${BUDGET_DEPTH + 1},`), rows), [["#NUM!"]]);
  });

  it("answers #NUM! for a table past the sheet's cells, its header row counted, before reading a node's rows", () => {
    const unread: TreeNode = {
      ...{ depth: 0, left: LEAF, right: LEAF, feature: LEAF, threshold: Number.NaN, impurity: 0, value: [0] },
      get samples(): number {
        throw new Error("a node read before the size check");
      },
    };
    const treeOf = (nodes: number, features: number) => ({ nodes: new Array<TreeNode>(nodes).fill(unread), classes: null, features });
    assert.equal(treeTable(treeOf(RULE_LEAVES_PAST_SHEET, 1), "rules"), NUM_ERROR);
    assert.equal(treeTable(treeOf(NODES_PAST_SHEET, 1), "nodes"), NUM_ERROR);
    assert.equal(treeTable(treeOf(1, FEATURES_PAST_SHEET), "importance"), NUM_ERROR);
  });
});

describe("TREE.PREDICT's work per leaf", () => {
  it("scans each leaf's shares once however many points reach it, in any order", () => {
    const reads = [0, 0];
    const leafValueReads = [0, 0];
    const countedShares = (at: number, shares: number[]): number[] => {
      const counted = [...shares];
      Object.defineProperty(counted, 1, {
        get: (): number => {
          reads[at - 1] = (reads[at - 1] ?? 0) + 1;
          return shares[1] ?? 0;
        },
      });
      return counted;
    };
    const countedLeaf = (at: number, shares: number[]): TreeNode => ({
      ...{ depth: 1, left: LEAF, right: LEAF, feature: LEAF, threshold: Number.NaN, samples: 1, impurity: 0 },
      get value(): number[] {
        leafValueReads[at - 1] = (leafValueReads[at - 1] ?? 0) + 1;
        return countedShares(at, shares);
      },
    });
    const root: TreeNode = { depth: 0, left: 1, right: 2, feature: 0, threshold: 0.5, samples: 2, impurity: 0.5, value: [0.5, 0.5] };
    const tree = { nodes: [root, countedLeaf(1, [1, 0]), countedLeaf(2, [0, 1])], classes: [0, 1], features: 1 };
    const points = Array.from({ length: SHEET_SIDE }, (_, at) => [at % 2]);
    const predicted = treePrediction(tree, points, "predict", false);
    assert.deepEqual(
      predicted,
      points.map(([x]) => [x]),
    );
    assert.deepEqual(reads, [1, 1]);
    assert.deepEqual(leafValueReads, [1, 1]);
  });
});

describe("TREE's work limit", () => {
  const distinct = (rows: number): { x: number[][]; y: number[]; width: number } => ({
    x: Array.from({ length: rows }, (_, row) => [row]),
    y: Array.from({ length: rows }, (_, row) => row),
    width: rows,
  });
  const stump: TreeOptions = { criterion: "gini", maxDepth: 1, minLeaf: 1, seed: 0 };

  it("charges every class for each threshold tried, refusing one count past the limit", () => {
    const rows = 5;
    const reads = (rows - 1) * rows;
    assert.equal(fitTree(distinct(rows), stump, reads)?.length, 3);
    assert.equal(fitTree(distinct(rows), stump, reads - 1), null);
  });

  it("stops trying thresholds once the limit is spent", () => {
    const rows = 100;
    const data = distinct(rows);
    const reads = { count: 0 };
    const y = data.y.map((_, row) => row);
    data.y.forEach((label, row) =>
      Object.defineProperty(y, row, {
        get: (): number => {
          reads.count += 1;
          return label;
        },
      }),
    );
    assert.equal(fitTree({ ...data, y }, stump, rows), null);
    // The node's sums read each label twice; then the one threshold allowed and the split's own walk move one row each.
    assert.equal(reads.count, 2 * rows + 2);
  });

  it("answers #NUM! for a stump over as many classes as rows past the limit, yet fits the same classes at one x", () => {
    const rows = Math.floor(Math.sqrt(MAX_SPLIT_WORK)) + 1;
    assert.ok((rows - 1) * rows > MAX_SPLIT_WORK);
    assert.deepEqual(answer(`=TREE(SEQUENCE(${rows}),SEQUENCE(${rows}),1)`), [["#NUM!"]]);
    assert.deepEqual(answer(`=TREE(SEQUENCE(${rows},1,1,0),SEQUENCE(${rows}),1,,,"nodes")`).length, 2);
  });
});

describe("TREE.PREDICT's spill limits", () => {
  it("spills a column taller than the sheet is wide, in the orientation known_y gives", () => {
    const leaf: TreeNode = { depth: 0, left: LEAF, right: LEAF, feature: LEAF, threshold: Number.NaN, samples: 2, impurity: 0.5, value: [0.5, 0.5] };
    const tree = { nodes: [leaf], classes: [0, 1], features: 1 };
    const points = Array.from({ length: MAX_TABLE_COLUMNS + 1 }, () => [0]);
    const shapeOf = (output: "predict" | "leaf" | "proba"): number[] => {
      const spill = treePrediction(tree, points, output, false);
      return Array.isArray(spill) ? [spill.length, spill[0]?.length ?? 0] : [];
    };
    assert.deepEqual(shapeOf("predict"), [MAX_TABLE_COLUMNS + 1, 1]);
    assert.deepEqual(shapeOf("leaf"), [MAX_TABLE_COLUMNS + 1, 1]);
    assert.deepEqual(shapeOf("proba"), [MAX_TABLE_COLUMNS + 2, 2]);
  });

  it("refuses a spill past the sheet before walking the tree", () => {
    const unwalked: TreeNode = {
      ...{ depth: 0, left: LEAF, right: LEAF, threshold: Number.NaN, samples: 1, impurity: 0, value: [1, 0] },
      get feature(): number {
        throw new Error("the tree walked for a refused spill");
      },
    };
    const points = (count: number): number[][] => Array.from({ length: count }, () => [0]);
    const classifier = { nodes: [unwalked], classes: [0, 1], features: 1 };
    assert.equal(treePrediction(classifier, points(MAX_TABLE_CELLS / 2), "proba", false), NUM_ERROR);
    assert.equal(treePrediction({ ...classifier, classes: null }, points(1), "proba", false), VALUE_ERROR);
    assert.equal(treePrediction(classifier, points(MAX_TABLE_COLUMNS + 1), "predict", true), NUM_ERROR);
    assert.equal(treePrediction(classifier, points(MAX_TABLE_COLUMNS + 1), "leaf", true), NUM_ERROR);
    assert.equal(treePrediction(classifier, points(MAX_TABLE_ROWS + 1), "leaf", false), NUM_ERROR);
  });

  it("answers #NUM! for a probability spill past the sheet's cells, its header row counted", () => {
    const classes = Array.from({ length: SHEET_SIDE }, (_, at) => at);
    const leaf: TreeNode = {
      depth: 0,
      left: LEAF,
      right: LEAF,
      feature: LEAF,
      threshold: Number.NaN,
      samples: SHEET_SIDE,
      impurity: 0,
      value: classes.map(() => 1 / SHEET_SIDE),
    };
    const points = (count: number): number[][] => Array.from({ length: count }, () => [0]);
    const tree = { nodes: [leaf], classes, features: 1 };
    assert.equal(treePrediction(tree, points(SHEET_SIDE), "proba", false), NUM_ERROR);
    const fitting = treePrediction(tree, points(SHEET_SIDE - 1), "proba", false);
    assert.ok(Array.isArray(fitting) && fitting.length === SHEET_SIDE);
  });
});

interface EntropyCase {
  counts: number[];
  impurity: number;
}

const isEntropyCase = (value: unknown): value is EntropyCase =>
  typeof value === "object" && value !== null && isNumbers(field(value, "counts")) && typeof field(value, "impurity") === "number";

describe("TREE's entropy with ln correctly rounded", () => {
  // At these counts this platform's libm log is an ulp off, so scikit-learn's impurity there differs in the last bit.
  referenceCases("tree-entropy-reference.json", isEntropyCase).forEach(({ counts, impurity }) => {
    it(`takes the rounded ln at counts ${counts.join(", ")}`, () => {
      const y = counts.flatMap((count, label) => new Array<number>(count).fill(label));
      const [root] = fitTree({ x: y.map(() => [0]), y, width: counts.length }, { criterion: "entropy", maxDepth: Infinity, minLeaf: 1, seed: 0 }) ?? [];
      assert.equal(root?.impurity, impurity);
    });
  });
});

const leafAt = (depth: number): TreeNode => ({ depth, left: LEAF, right: LEAF, feature: LEAF, threshold: Number.NaN, samples: 1, impurity: 0, value: [0] });

/** A leaf whose rows must not be read: a rule's row built for it fails the test. */
const unreadLeafAt = (depth: number): TreeNode => ({
  ...{ depth, left: LEAF, right: LEAF, feature: LEAF, threshold: Number.NaN, impurity: 0, value: [0] },
  get samples(): number {
    throw new Error("an overlong rule's row built");
  },
});

/** A left spine of `depth` splits on x1, its root at `rootThreshold`, then its deepest leaf and the right leaves, in preorder. */
function spine(depth: number, rootThreshold: number, deepest: TreeNode): FittedTree {
  const branch = (at: number): TreeNode => ({
    ...{ depth: at, left: at + 1, right: 2 * depth - at, feature: 0, threshold: at === 0 ? rootThreshold : SPINE_THRESHOLD },
    ...{ samples: 1, impurity: 0, value: [0] },
  });
  const rights = Array.from({ length: depth }, (_, step) => leafAt(depth - step));
  return { nodes: [...Array.from({ length: depth }, (_, at) => branch(at)), deepest, ...rights], classes: null, features: 1 };
}

describe("TREE's rule length limit", () => {
  it("writes a rule of exactly a cell's length and refuses one character more before building its row", () => {
    const atLimit = treeTable(spine(LIMIT_SPINE_DEPTH, SPINE_THRESHOLD, leafAt(LIMIT_SPINE_DEPTH)), "rules");
    assert.ok(Array.isArray(atLimit));
    assert.equal(String(atLimit[1]?.[1]).length, MAX_TEXT_LENGTH);
    assert.equal(treeTable(spine(LIMIT_SPINE_DEPTH, LONGER_THRESHOLD, unreadLeafAt(LIMIT_SPINE_DEPTH)), "rules"), VALUE_ERROR);
  });
});
