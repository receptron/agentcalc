/**
 * A binary min-heap of entries ordered by key, then by the order they were pushed in (as Python's heapq
 * with a counter orders them). Pure apart from the heap it is handed.
 */

export interface HeapEntry<T> {
  key: number;
  order: number;
  value: T;
}

const before = <T>(left: HeapEntry<T>, right: HeapEntry<T>): boolean => left.key < right.key || (left.key === right.key && left.order < right.order);

const parentOf = (at: number): number => Math.floor((at - 1) / 2);

function swap<T>(heap: HeapEntry<T>[], first: number, second: number): void {
  const held = heap[first];
  const other = heap[second];
  if (held === undefined || other === undefined) return;
  heap[first] = other;
  heap[second] = held;
}

/** Adds an entry, sifting it up to its place. */
export function heapPush<T>(heap: HeapEntry<T>[], entry: HeapEntry<T>): void {
  heap.push(entry);
  const siftUp = (at: number): void => {
    const parent = parentOf(at);
    const here = heap[at];
    const above = heap[parent];
    if (at === 0 || here === undefined || above === undefined || !before(here, above)) return;
    swap(heap, at, parent);
    siftUp(parent);
  };
  siftUp(heap.length - 1);
}

/** The child of `at` that should rise in its place: the smaller one, or undefined when neither is before it. */
function risingChild<T>(heap: HeapEntry<T>[], at: number): number | undefined {
  const here = heap[at];
  if (here === undefined) return undefined;
  const children = [2 * at + 1, 2 * at + 2].filter((child) => child < heap.length);
  const smallest = children.reduce<number | undefined>((best, child) => {
    const candidate = heap[child];
    const current = best === undefined ? here : heap[best];
    return candidate !== undefined && current !== undefined && before(candidate, current) ? child : best;
  }, undefined);
  return smallest;
}

/** Removes and answers the least entry; undefined when the heap is empty. */
export function heapPop<T>(heap: HeapEntry<T>[]): HeapEntry<T> | undefined {
  const top = heap[0];
  const last = heap.pop();
  if (top === undefined || last === undefined || heap.length === 0) return top;
  heap[0] = last;
  const siftDown = (at: number): void => {
    const child = risingChild(heap, at);
    if (child === undefined) return;
    swap(heap, at, child);
    siftDown(child);
  };
  siftDown(0);
  return top;
}
