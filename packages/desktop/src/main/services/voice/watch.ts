import type { Bus } from "@cocoon/gateway";

/**
 * Whether the microphone of a meeting is open: there is one at most. `onChange` says when that begins and ends, so that
 * the computer stays awake meanwhile. `over` waits for the end, and no longer than it is told.
 */
export function watchMeeting(bus: Pick<Bus, "on">, onChange: (live: boolean) => void) {
  let live: string | null = null;
  const waiting: Array<() => void> = [];

  const become = (id: string | null): void => {
    const changed = (id === null) !== (live === null);
    live = id;
    if (!changed) return;
    onChange(live !== null);
    if (live === null) for (const done of waiting.splice(0)) done();
  };
  bus.on((event) => {
    if (event.type === "recording" && event.recording.state === "recording") become(event.recording.id);
    else if (event.type === "recording" && event.recording.id === live) become(null);
    else if (event.type === "recording_deleted" && event.recordingId === live) become(null);
  });

  return {
    isLive: (): boolean => live !== null,
    over: (atMostMs: number): Promise<void> =>
      new Promise((done) => {
        if (live === null) return done();
        const late = setTimeout(done, atMostMs);
        waiting.push(() => {
          clearTimeout(late);
          done();
        });
      }),
  };
}
