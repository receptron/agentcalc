/**
 * scikit-learn's `simultaneous_sort(..., use_three_way_partition=True)` (sklearn/utils/_sorting.pyx): an introsort with a
 * median-of-three pivot and a three-way partition, heapsort past its depth and insertion sort below sixteen values,
 * moving each value's sample index with it. Equal values end in the order this sort leaves them, which a decision tree's
 * sums of y then follow, so the order is reproduced step for step rather than by any stable sort. Pure.
 */

/** A window of two parallel arrays: values and their sample indices, from `start` for `length` places. */
interface Span {
  values: number[];
  indices: number[];
  start: number;
  length: number;
}

const INSERTION_LIMIT = 15;

const at = (span: Span, offset: number): number => span.values[span.start + offset] ?? 0;

function swap(span: Span, first: number, second: number): void {
  const [a, b] = [span.start + first, span.start + second];
  [span.values[a], span.values[b]] = [span.values[b] ?? 0, span.values[a] ?? 0];
  [span.indices[a], span.indices[b]] = [span.indices[b] ?? 0, span.indices[a] ?? 0];
}

/** Bentley and McIlroy's median of the first, middle and last values. */
function medianOfThree(span: Span): number {
  const [a, b, c] = [at(span, 0), at(span, Math.trunc(span.length / 2)), at(span, span.length - 1)];
  if (a < b) {
    if (b < c) return b;
    return a < c ? c : a;
  }
  if (b < c) return a < c ? a : c;
  return b;
}

function insertionSort(span: Span): void {
  Array.from({ length: Math.max(span.length - 1, 0) }, (_, step) => step + 1).forEach((from) => {
    const [value, index] = [at(span, from), span.indices[span.start + from] ?? 0];
    const place = { at: from };
    while (place.at > 0 && at(span, place.at - 1) > value) {
      span.values[span.start + place.at] = at(span, place.at - 1);
      span.indices[span.start + place.at] = span.indices[span.start + place.at - 1] ?? 0;
      place.at -= 1;
    }
    span.values[span.start + place.at] = value;
    span.indices[span.start + place.at] = index;
  });
}

/** One sift of the heap in [root, end): the largest of a node and its children moves up, until none is larger. */
function siftDown(span: Span, root: number, end: number): void {
  const node = { at: root };
  for (;;) {
    const child = node.at * 2 + 1;
    const largerLeft = child < end && at(span, node.at) < at(span, child) ? child : node.at;
    const largest = child + 1 < end && at(span, largerLeft) < at(span, child + 1) ? child + 1 : largerLeft;
    if (largest === node.at) return;
    swap(span, node.at, largest);
    node.at = largest;
  }
}

function heapSort(span: Span): void {
  const firstParent = Math.trunc((span.length - 2) / 2);
  Array.from({ length: firstParent + 1 }, (_, step) => firstParent - step).forEach((start) => siftDown(span, start, span.length));
  Array.from({ length: span.length - 1 }, (_, step) => span.length - 1 - step).forEach((end) => {
    swap(span, 0, end);
    siftDown(span, 0, end);
  });
}

/** The three-way partition about `pivot`: where the values below it end and the values above it start. */
function partitionAbout(span: Span, pivot: number): { below: number; above: number } {
  const marks = { scan: 0, below: 0, above: span.length };
  while (marks.scan < marks.above) {
    const value = at(span, marks.scan);
    if (value < pivot) {
      swap(span, marks.scan, marks.below);
      marks.scan += 1;
      marks.below += 1;
    } else if (value > pivot) {
      marks.above -= 1;
      swap(span, marks.scan, marks.above);
    } else marks.scan += 1;
  }
  return { below: marks.below, above: marks.above };
}

function introsort(span: Span, depthLeft: number): void {
  const window = { ...span };
  const depth = { left: depthLeft };
  while (window.length > INSERTION_LIMIT) {
    if (depth.left <= 0) {
      heapSort(window);
      return;
    }
    depth.left -= 1;
    const { below, above } = partitionAbout(window, medianOfThree(window));
    introsort({ ...window, length: below }, depth.left);
    window.start += above;
    window.length -= above;
  }
  insertionSort(window);
}

/** Sorts values[start, start + length) ascending, carrying indices along, as scikit-learn's tree splitter sorts a feature. */
export function simultaneousSort(values: number[], indices: number[], start: number, length: number): void {
  if (length === 0) return;
  introsort({ values, indices, start, length }, 2 * Math.trunc(Math.log2(length)));
}
