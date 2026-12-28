import { oneOf, text } from "../body.js";
import { admin, noContent, type Route } from "../router.js";

/** What is remembered from one conversation to the next. The computer only: a phone neither reads it nor writes in it. */
export const memoryRoutes: Route[] = [
  admin("GET", "/api/memory", ({ services }) => services.memory.list()),
  admin("PATCH", "/api/memory/:id", async ({ services, param, body }) => services.memory.change(param("id"), text(await body(), "text", 2000))),
  admin("DELETE", "/api/memory/:id", ({ services, param }) => {
    services.memory.remove(param("id"));
    return noContent;
  }),
  admin("DELETE", "/api/memory", ({ services }) => {
    services.memory.clear();
    return noContent;
  }),
  admin("POST", "/api/messages/:id/remembered/undo", ({ services, param }) => services.memory.undo(param("id"))),
  admin("POST", "/api/messages/:id/offer", async ({ services, param, body }) => services.memory.answer(param("id"), oneOf((await body()).answer, ["yes", "no"]))),
];
