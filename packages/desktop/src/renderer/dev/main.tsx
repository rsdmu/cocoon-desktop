/**
 * One area alone, on the mock client. Never built into the product.
 * /dev/index.html?area=chat&lang=fr&theme=dark   →  dev/areas/chat.tsx (default export)
 */
import { createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "@cocoon/kit/fonts.css";
import "@cocoon/kit/tokens.css";
import "@cocoon/kit/base.css";

const query = new URLSearchParams(location.search);
const area = query.get("area") ?? "";
const pages = import.meta.glob<{ default: ComponentType }>("./areas/*.tsx");
document.documentElement.className = query.get("theme") === "dark" ? "dark" : "light";
document.documentElement.lang = query.get("lang") === "fr" ? "fr" : "en";

const root = createRoot(document.getElementById("root")!);
const load = pages[`./areas/${area}.tsx`];
if (!load) {
  root.render(
    createElement("ul", null, Object.keys(pages).map((path) => {
      const name = path.slice("./areas/".length, -".tsx".length);
      return createElement("li", { key: name }, createElement("a", { href: `?area=${name}` }, name));
    })),
  );
} else {
  const { startMock } = await import("../client/mock/start.js");
  await startMock({ locale: query.get("lang") === "fr" ? "fr" : "en", theme: query.get("theme") === "dark" ? "dark" : "light" });
  const { default: Page } = await load();
  root.render(createElement(Page));
}
