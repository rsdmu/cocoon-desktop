import { createGoogle } from "./google/index.js";
import type { GoogleEndpoints } from "./google/endpoints.js";
import { createMicrosoft, type MicrosoftEndpoints } from "./microsoft/index.js";
import type { Provider } from "./types.js";

/** Tests point these at a server of this computer. */
export interface EndpointOverrides {
  google?: Partial<GoogleEndpoints>;
  microsoft?: Partial<MicrosoftEndpoints>;
}

/** Every provider with an account, in the order of the page. A new one is one more line. */
export const createProviders = (endpoints: EndpointOverrides = {}): Provider[] => [
  createGoogle(endpoints.google),
  createMicrosoft(endpoints.microsoft),
];
