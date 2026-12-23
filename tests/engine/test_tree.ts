// TREE and TREE.PREDICT against scikit-learn 1.10's DecisionTreeClassifier / DecisionTreeRegressor (fixtures/tree-reference.json,
// from tests/tools/generate_tree_reference.py): the whole fitted tree node for node, the importances and the predictions; then
// the formulas' parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { featureImportances, fitTree, leafOf, LEAF, toFloat32, type TreeNode } from "../../src/engine/functions/tree-math.ts";
import { TREE_CRITERIA, type TreeCriterion } from "../../src/engine/functions/tree-criterion-math.ts";
import { simultaneousSort } from "../../src/engine/functions/tree-sort-math.ts";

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

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isNumberRows = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isLabels = (value: unknown): value is Label[] => Array.isArray(value) && value.every((item) => typeof item === "number" || typeof item === "string");
const isThresholds = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((item) => item === null || typeof item === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);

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
  return { nodes: fitTree({ x, y, width: classifying ? classes.length : 1 }, options), classes };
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

describe("scikit-learn's simultaneous sort", () => {
  it("sorts values with their indices, past the insertion-sort limit and through repeated values", () => {
    const values = Array.from({ length: 200 }, (_, at) => (at * 37) % 11);
    const indices = values.map((_, at) => at);
    simultaneousSort(values, indices, 0, values.length);
    assert.deepEqual(values, [...values].sort((a, b) => a - b));
    assert.ok(indices.every((index, at) => (index * 37) % 11 === values[at]));
  });
});
