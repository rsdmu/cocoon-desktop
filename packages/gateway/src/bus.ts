import type { GatewayEvent } from "@cocoon/shared";
import type { Bus } from "./ports.js";

/** Events go out in the order they are emitted. A listener that fails never stops the others. */
export function createBus(): Bus {
  const listeners = new Set<(event: GatewayEvent) => void>();
  return {
    emit(event) {
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch (error) {
          console.error("[gateway] a listener failed on", event.type, error);
        }
      }
    },
    on(listener) {
      // Wrapped, so that the same function can be added twice and removed once.
      const own = (event: GatewayEvent): void => listener(event);
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
  };
}
