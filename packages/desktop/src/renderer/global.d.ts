import type { CocoonBridgeApi } from "@cocoon/shared";

declare global {
  interface Window {
    cocoon: CocoonBridgeApi;
  }
}

export {};
