import type { Bilingual, ErrorCode, GatewayEvent, LocaleCode, Settings } from "@cocoon/shared";
import { clientWords } from "../say.js";
import { ClientError } from "../types.js";
import { fixtures, type Fixtures, type MockKind } from "./state.js";

export function refuse(code: ErrorCode, words: Bilingual): never {
  throw new ClientError(code, words);
}
const copy = <T>(value: T): T => structuredClone(value);

/** What every part of the mock stands on: the invented office, the events, and the time a request takes. */
export class Office {
  protected readonly held: Fixtures;
  private readonly listeners = new Set<(event: GatewayEvent) => void>();

  constructor(
    protected readonly locale: LocaleCode,
    private readonly kind: MockKind = "full",
    settings: Partial<Settings> = {},
    private readonly pace = 1,
  ) {
    this.held = fixtures(locale, kind, settings);
  }

  events(onEvent: (event: GatewayEvent) => void, onLink: (state: "on" | "off") => void): () => void {
    this.listeners.add(onEvent);
    onLink(this.kind === "offline" ? "off" : "on");
    return () => void this.listeners.delete(onEvent);
  }

  /** Public so that a test or a dev page can play an event of another device. */
  emit(event: GatewayEvent): void {
    for (const listener of [...this.listeners]) listener(copy(event));
  }

  protected wait(ms: number): Promise<void> {
    return ms * this.pace === 0 ? Promise.resolve() : new Promise((done) => setTimeout(done, ms * this.pace));
  }

  /** Each request takes a moment, and fails like the real one when the link is off. */
  protected async reply<T>(answer: () => T | Promise<T>, ms = 120): Promise<T> {
    await this.wait(ms);
    if (this.kind === "offline") refuse("offline", clientWords.offline);
    return copy(await answer());
  }
}
