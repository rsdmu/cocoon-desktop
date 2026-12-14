import { GENERIC_ADAPTER_ID, genericAdapter } from "./genericAdapter.js";
import { INKLING_ADAPTER_ID, inklingAdapter } from "./inklingAdapter.js";
import { NANBEIGE_ADAPTER_ID, nanbeigeAdapter } from "./nanbeigeAdapter.js";
import { QWEN4_ADAPTER_ID, qwen4Adapter } from "./qwen4Adapter.js";
import type { ModelAdapter } from "./types.js";

export interface ModelAdapterRegistryOptions {
  /** Whether to pre-register Cocoon's 4 built-in adapters. Defaults to `true`. */
  readonly includeBuiltins?: boolean;
}

const FAMILY_PREFIX_HINTS: ReadonlyArray<readonly [string, string]> = [
  ["nanbeige", NANBEIGE_ADAPTER_ID],
  ["inkling", INKLING_ADAPTER_ID],
  ["qwen4", QWEN4_ADAPTER_ID],
];

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

function canonicalToken(value: string): string {
  return normalizeKey(value).replace(/[^a-z0-9]+/g, "");
}

/**
 * Registry of {@link ModelAdapter} implementations keyed by `adapter.id`.
 *
 * Ships pre-populated with Cocoon's official local adapters (`nanbeige-4.3`,
 * `inkling-2-mini`, `qwen4-35b-a3b`, and the `generic-gguf` fallback) while
 * exposing {@link register} as a clean extension hook for custom or community
 * fine-tuned GGUF checkpoints.
 */
export class ModelAdapterRegistry {
  private readonly adapters = new Map<string, ModelAdapter>();

  constructor(options: ModelAdapterRegistryOptions = {}) {
    if (options.includeBuiltins !== false) {
      this.register(nanbeigeAdapter);
      this.register(inklingAdapter);
      this.register(qwen4Adapter);
      this.register(genericAdapter);
    }
  }

  /**
   * Registers a new {@link ModelAdapter} or replaces an existing adapter with the same `id`.
   */
  public register(adapter: ModelAdapter): this {
    if (!adapter || typeof adapter.id !== "string" || adapter.id.trim().length === 0) {
      throw new Error("ModelAdapter.id must be a non-empty string.");
    }
    if (typeof adapter.family !== "string" || adapter.family.trim().length === 0) {
      throw new Error(`ModelAdapter "${adapter.id}" must declare a non-empty family.`);
    }
    this.adapters.set(normalizeKey(adapter.id), adapter);
    return this;
  }

  /**
   * Retrieves a registered adapter by its exact `adapterId` (case-insensitive),
   * or `undefined` if not registered.
   */
  public get(adapterId: string): ModelAdapter | undefined {
    if (typeof adapterId !== "string" || adapterId.trim().length === 0) {
      return undefined;
    }
    return this.adapters.get(normalizeKey(adapterId));
  }

  /**
   * Returns `true` if an adapter with the given `adapterId` is registered.
   */
  public has(adapterId: string): boolean {
    return this.get(adapterId) !== undefined;
  }

  /**
   * Returns all currently registered adapters in registration order.
   */
  public list(): ModelAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Resolves the best {@link ModelAdapter} for a model family or repository identifier
   * (e.g. `"nanbeige4.3-3b"`, `"inkling-2-mini"`, `"qwen4-35b-a3b"`, `"Qwen/Qwen4-35B-A3B"`).
   * Falls back cleanly to `"generic-gguf"` for unknown or community GGUF checkpoints.
   */
  public resolveForFamily(family: string): ModelAdapter {
    const fallback = this.get(GENERIC_ADAPTER_ID) ?? genericAdapter;
    if (typeof family !== "string" || family.trim().length === 0) {
      return fallback;
    }

    const normalized = normalizeKey(family);
    const canonical = canonicalToken(family);
    const specialized = this.list().filter(
      (adapter) => normalizeKey(adapter.id) !== GENERIC_ADAPTER_ID,
    );

    // 1. Exact family or adapter ID match (reverse order lets newer custom overrides win).
    for (let i = specialized.length - 1; i >= 0; i -= 1) {
      const adapter = specialized[i];
      if (normalizeKey(adapter.family) === normalized || normalizeKey(adapter.id) === normalized) {
        return adapter;
      }
    }

    // 2. Canonical punctuation-insensitive exact match.
    for (let i = specialized.length - 1; i >= 0; i -= 1) {
      const adapter = specialized[i];
      if (
        canonicalToken(adapter.family) === canonical ||
        canonicalToken(adapter.id) === canonical
      ) {
        return adapter;
      }
    }

    // 3. Family containment / prefix match (supports repo slugs & versioned custom families).
    for (let i = specialized.length - 1; i >= 0; i -= 1) {
      const adapter = specialized[i];
      const adapterFamily = normalizeKey(adapter.family);
      const adapterId = normalizeKey(adapter.id);
      if (
        normalized.includes(adapterFamily) ||
        normalized.includes(adapterId) ||
        canonical.includes(canonicalToken(adapter.family))
      ) {
        return adapter;
      }
    }

    // 4. Known built-in family prefix aliases (e.g. "nanbeige", "inkling", "qwen4").
    for (const [prefix, adapterId] of FAMILY_PREFIX_HINTS) {
      if (canonical.startsWith(prefix) || normalized.includes(prefix)) {
        const matched = this.get(adapterId);
        if (matched) {
          return matched;
        }
      }
    }

    return fallback;
  }
}

/**
 * Creates a fresh {@link ModelAdapterRegistry} pre-loaded with all Cocoon built-in adapters.
 */
export function createDefaultModelAdapterRegistry(): ModelAdapterRegistry {
  return new ModelAdapterRegistry({ includeBuiltins: true });
}

/**
 * Default shared {@link ModelAdapterRegistry} instance for Cocoon runtimes.
 */
export const defaultModelAdapterRegistry = createDefaultModelAdapterRegistry();
