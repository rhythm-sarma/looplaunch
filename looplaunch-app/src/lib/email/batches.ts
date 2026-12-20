/**
 * How the morning emails go through people: a batch at a time. Each batch is claimed in the
 * database with one query and recorded with one, and its emails go out together. Small enough
 * that a server restart in the middle touches only the batch it was on.
 */
export const BATCH_SIZE = 20;

export function inBatches<T>(items: T[], size = BATCH_SIZE): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** Items sharing a key, in the order the keys first appear. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}
