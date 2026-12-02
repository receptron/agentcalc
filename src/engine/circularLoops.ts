/**
 * The circular references among formula cells: given which cells each formula cell read, the groups
 * of cells that read each other round in a loop. A cell only reading a loop is in none.
 */

/** Which cells each formula cell read, by key. */
export type CellReads = ReadonlyMap<string, ReadonlySet<string>>;

interface Search {
  reads: CellReads;
  order: Map<string, number>;
  lowest: Map<string, number>;
  stack: string[];
  onStack: Set<string>;
  groups: string[][];
}

const neighbours = (search: Search, key: string): readonly string[] => [...(search.reads.get(key) ?? [])];

/** Lowers `key`'s reach to what `next` reaches, visiting `next` first when it is new. */
function follow(search: Search, key: string, next: string): void {
  if (!search.order.has(next)) {
    visit(search, next);
    search.lowest.set(key, Math.min(search.lowest.get(key) ?? 0, search.lowest.get(next) ?? 0));
  } else if (search.onStack.has(next)) {
    search.lowest.set(key, Math.min(search.lowest.get(key) ?? 0, search.order.get(next) ?? 0));
  }
}

/** Takes the group `key` heads off the stack. */
function closeGroup(search: Search, key: string): void {
  const group: string[] = [];
  const take = (): void => {
    const member = search.stack.pop();
    if (member === undefined) return;
    search.onStack.delete(member);
    group.push(member);
    if (member !== key) take();
  };
  take();
  const readsItself = search.reads.get(key)?.has(key) ?? false;
  if (group.length > 1 || readsItself) search.groups.push(group);
}

/** Tarjan's search from `key`. */
function visit(search: Search, key: string): void {
  const index = search.order.size;
  search.order.set(key, index);
  search.lowest.set(key, index);
  search.stack.push(key);
  search.onStack.add(key);
  neighbours(search, key).forEach((next) => follow(search, key, next));
  if (search.lowest.get(key) === index) closeGroup(search, key);
}

/** Each loop's cells: the groups of cells that each reach every other one by reading, and a cell
 *  that reads itself. Every key read or reading is considered, in the order the reads were given. */
export function circularLoops(reads: CellReads): string[][] {
  const search: Search = { reads, order: new Map(), lowest: new Map(), stack: [], onStack: new Set(), groups: [] };
  reads.forEach((_, key) => {
    if (!search.order.has(key)) visit(search, key);
  });
  return search.groups;
}
