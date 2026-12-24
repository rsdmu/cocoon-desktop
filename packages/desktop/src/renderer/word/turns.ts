export type Turns = <T>(act: () => Promise<T>) => Promise<T>;

/** One act at a time, in the order they were asked. A failure does not stop the next. */
export function createTurns(): Turns {
  let last: Promise<unknown> = Promise.resolve();
  return (act) => {
    const mine = last.then(act);
    last = mine.catch(() => undefined);
    return mine;
  };
}
