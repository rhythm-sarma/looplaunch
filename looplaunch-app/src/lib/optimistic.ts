/**
 * Changes that show on screen before the server answers.
 *
 * Saves go out one after another, so quick changes land in the order they were made. If one fails,
 * only that one is taken back: changes made after it stay, applied to what was really saved.
 */

export interface OptimisticChange<T> {
  /** What's changing, e.g. one script's status. Changes with the same key build on each other. */
  key: string;
  /** What's on screen now (what's saved, when no change to it is still on its way) */
  current: T;
  apply: (value: T) => T;
  /** Saves it. Gets the value to save; throws if it couldn't. */
  save: (next: T) => Promise<unknown>;
  show: (value: T) => void;
}

interface Part<T> {
  saved: T;
  /** Changes on screen that aren't saved yet, oldest first */
  waiting: ((value: T) => T)[];
}

export interface OptimisticSaves {
  /** Shows the change at once. Resolves when it's saved; rejects once it has been taken back. */
  change<T>(change: OptimisticChange<T>): Promise<void>;
}

export function createOptimisticSaves(): OptimisticSaves {
  const parts = new Map<string, Part<unknown>>();
  let last: Promise<unknown> = Promise.resolve();

  return {
    change<T>({ key, current, apply, save, show }: OptimisticChange<T>): Promise<void> {
      const part = (parts.get(key) as Part<T> | undefined) ?? { saved: current, waiting: [] };
      parts.set(key, part as Part<unknown>);
      part.waiting.push(apply);
      const showAll = () => show(part.waiting.reduce((value, next) => next(value), part.saved));
      showAll();

      const result = last.then(async () => {
        try {
          const next = apply(part.saved);
          await save(next);
          part.saved = next;
        } finally {
          // Saves go in order, so this change is the oldest one waiting.
          part.waiting.shift();
          if (!part.waiting.length) parts.delete(key);
          showAll();
        }
      });
      last = result.catch(() => {});
      return result;
    },
  };
}
