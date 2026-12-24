import type { AppState, Settings } from "@cocoon/shared";

/**
 * The settings a person chose and the gateway has not answered yet. Whatever it says meanwhile was
 * decided before them, so they are laid over it: a late reply never takes back a newer choice.
 */
export interface Choices {
  /** The settings to show, now that the gateway has said these. */
  over: (settings: Settings) => Settings;
  app: (app: AppState) => AppState;
  /** Sends one choice after the other, so that the last one made is the last one kept. A reset is one, with nothing to show yet. */
  make: (values: Partial<Settings>, send: () => Promise<Settings>) => Promise<Settings>;
}

export function createChoices(show: (settings: Settings) => unknown): Choices {
  let known: Settings | null = null;
  let waiting: Partial<Settings>[] = [];
  let last: Promise<unknown> = Promise.resolve();
  const over = (settings: Settings): Settings => {
    known = settings;
    return Object.assign({}, settings, ...waiting) as Settings;
  };
  const again = () => known && show(over(known));
  return {
    over,
    app: (app) => ({ ...app, settings: over(app.settings) }),
    make(values, send) {
      const alone = waiting.length === 0;
      waiting = [...waiting, values];
      again();
      const work = (alone ? send() : last.then(send)).then((settings) => (known = settings)).finally(() => {
        // Kept, it is in what the gateway says; refused, it goes, and only it.
        waiting = waiting.filter((one) => one !== values);
        again();
      });
      last = work.catch(() => undefined);
      return work;
    },
  };
}
