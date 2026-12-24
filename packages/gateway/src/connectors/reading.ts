import type { ConnectorItem } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { capText } from "./text.js";
import { MAX_ITEMS, badItem, cite, type Call, type CapabilitySpec, type ItemKind, type Provider, type ReadResult } from "./types.js";

/** When a search is attached instead of one item, the first results are read. */
const READ_FROM_SEARCH = 3;
/** For each kind, when several are searched at once. */
const EACH_OF_SEVERAL = 12;

export interface Reading {
  search(query: string, kind?: string, signal?: AbortSignal): Promise<ConnectorItem[]>;
  item(itemId: string, signal: AbortSignal): Promise<ReadResult>;
  firstOf(query: string, signal: AbortSignal): Promise<ReadResult>;
}

/** Finds and reads things in an account. `use` refuses what is off and gives what is left. */
export function createReading(input: {
  provider: Provider;
  use: (wanted: (spec: CapabilitySpec) => boolean) => CapabilitySpec[];
  call: (options: { signal?: AbortSignal }) => Call;
}): Reading {
  const { provider, use, call } = input;
  const isKind = (kind: string): kind is ItemKind => Object.hasOwn(provider.sources, kind);

  async function search(query: string, kind?: string, signal?: AbortSignal): Promise<ConnectorItem[]> {
    if (kind !== undefined && !isKind(kind)) throw badItem();
    const kinds = use((spec) => spec.kind !== undefined && (kind === undefined || spec.kind === kind)).flatMap((spec) => spec.kind ?? []);
    const limit = kinds.length === 1 ? MAX_ITEMS : EACH_OF_SEVERAL;
    const results = await Promise.allSettled(kinds.map((one) => provider.sources[one].search(call({ signal }), query, limit)));
    const found = results.flatMap((result) => (result.status === "fulfilled" ? result.value.slice(0, limit) : []));
    const failed = results.find((result) => result.status === "rejected");
    // One part that fails does not hide what the others found.
    if (found.length === 0 && failed) throw failed.reason;
    return nearestFirst(found).slice(0, MAX_ITEMS);
  }

  async function item(itemId: string, signal: AbortSignal): Promise<ReadResult> {
    const split = itemId.indexOf(":");
    const kind = itemId.slice(0, Math.max(0, split));
    if (!isKind(kind)) throw badItem();
    use((spec) => spec.kind === kind);
    const id = itemId.slice(split + 1);
    const reading = await provider.sources[kind].read(call({ signal }), id);
    const text = capText(reading.text);
    return { text, citations: [cite(`connector://${provider.id}/${kind}/${encodeURIComponent(id)}`, reading.title, reading.location, text)] };
  }

  async function firstOf(query: string, signal: AbortSignal): Promise<ReadResult> {
    const items = (await search(query, undefined, signal)).slice(0, READ_FROM_SEARCH);
    const parts = await Promise.all(
      items.map(async (one): Promise<ReadResult> => {
        try {
          return await item(one.id, signal);
        } catch (error) {
          if (!(error instanceof GatewayError) || !["unsupported", "not_found"].includes(error.code)) throw error;
          return { text: `${one.title}\n[Not read: ${error.words.en} / Non lu : ${error.words.fr}]`, citations: [] };
        }
      }),
    );
    return { text: capText(parts.map((part) => part.text).join("\n\n———\n\n")), citations: parts.flatMap((part) => part.citations) };
  }

  return { search, item, firstOf };
}

/** Around now: the last mails and files, the next events. */
function nearestFirst(items: ConnectorItem[]): ConnectorItem[] {
  const distance = ({ date }: ConnectorItem): number => {
    const at = date ? Date.parse(date) : Number.NaN;
    return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : Math.abs(Date.now() - at);
  };
  return items.sort((a, b) => distance(a) - distance(b));
}
