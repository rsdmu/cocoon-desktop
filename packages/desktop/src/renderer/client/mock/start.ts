import type { LocaleCode, Settings } from "@cocoon/shared";
import { startStore } from "../store.js";
import { MockClient } from "./client.js";
import type { MockKind } from "./state.js";

/** Puts the invented office in the store. `pace: 0` answers at once, for tests. */
export async function startMock(input: { locale: LocaleCode; theme: Settings["theme"]; state?: MockKind; pace?: number }): Promise<MockClient> {
  const mock = new MockClient(input.locale, input.state ?? "full", { theme: input.theme }, input.pace);
  await startStore(mock);
  return mock;
}
