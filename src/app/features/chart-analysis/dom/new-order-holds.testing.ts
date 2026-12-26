/** `navigator.locks` for specs (jsdom has none): one holder at a time, in order, for every simulated tab. */
export function fakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request(_name: string, options: unknown, callback?: () => unknown): Promise<unknown> {
      const run = callback ?? (options as () => unknown);
      const result = tail.then(() => run());
      tail = result.catch(() => undefined);
      return result;
    },
  };
}
