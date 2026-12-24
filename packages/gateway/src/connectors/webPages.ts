import type { BrowserReader } from "./browser.js";
import type { ConnectorStore } from "./store.js";
import { capText } from "./text.js";
import { capabilityOff, cite, fail, off, switched, type Connection } from "./types.js";

const ID = "browser";
const NAME = "Web";
const READ_PAGES = { id: "read_pages", access: "read" as const, label: { en: "Read public pages", fr: "Lire les pages publiques" } };

const readsOnly = () => fail("unsupported", "Cocoon only reads web pages.", "Cocoon lit seulement les pages Web.");

/** Public pages by their address: no account, only on or off. */
export function createWebPages(reader: BrowserReader, store: ConnectorStore): Connection {
  const use = (): void => {
    const at = store.get(ID);
    if (!at.on) throw off(NAME);
    if (at.turnedOff.includes(READ_PAGES.id)) throw capabilityOff(NAME);
  };
  return {
    view() {
      const at = store.get(ID);
      return {
        id: ID,
        name: NAME,
        description: {
          en: "Reads the address you give.",
          fr: "Lit l’adresse que vous donnez.",
        },
        state: at.on ? "on" : "off",
        readOnly: true,
        capabilities: [{ ...READ_PAGES, enabled: !at.turnedOff.includes(READ_PAGES.id) }],
        // No fixed list: each page is named by the person.
        hosts: [],
        lastUsedAt: at.lastUsedAt,
      };
    },
    setup() {
      throw fail("bad_request", "This connection needs no setup.", "Cette connexion n’a pas besoin de configuration.");
    },
    async connect() {
      store.update(ID, { on: true });
    },
    cancel: () => undefined,
    async disconnect() {
      store.update(ID, { on: false });
    },
    patch({ readOnly, capabilities }) {
      if (readOnly === false) throw readsOnly();
      store.update(ID, { turnedOff: switched(store.get(ID).turnedOff, [READ_PAGES.id], capabilities) });
    },
    async items(query) {
      use();
      return reader.items(query);
    },
    async read({ itemId, query }, signal) {
      use();
      const page = await reader.read(itemId ?? query, signal);
      const text = capText(page.text);
      return { text, citations: [cite(page.url, page.title, page.url, text)] };
    },
    async act() {
      throw readsOnly();
    },
    dispose: () => undefined,
  };
}
