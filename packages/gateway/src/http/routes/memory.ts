import { ids, oneOf, text } from "../body.js";
import { notAllowed } from "../errors.js";
import { admin, noContent, scoped, type Context, type Route } from "../router.js";
import { messageFor } from "../scope.js";

/** The message to act on. A phone: one that it sees, when it may change things and the memory is on for phones. */
function messageId({ services, guard, param }: Context): string {
  const message = services.sessions.getMessage(param("id"));
  guard.session(message.sessionId, true);
  if (!guard.isAdmin() && !(guard.seesMessage(message) && guard.remembers(message.sessionId))) throw notAllowed();
  return message.id;
}

/** What is remembered from one conversation to the next. The list is for the computer only; under a message, a phone acts too. */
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
  admin("POST", "/api/memory/seen", async ({ services, body }) => {
    services.memory.seen(ids((await body()).ids, 500));
    return noContent;
  }),
  admin("GET", "/api/memory/review", ({ services }) => ({ review: services.memory.lastReview() })),
  admin("POST", "/api/memory/review/:id/undo", ({ services, param }) => {
    services.memory.undoReview(param("id"));
    return services.memory.list();
  }),
  scoped("POST", "/api/messages/:id/remembered/undo", (context) => messageFor(context.guard, context.services.memory.undo(messageId(context)))),
  scoped("POST", "/api/messages/:id/offer", async (context) => {
    const id = messageId(context);
    return messageFor(context.guard, context.services.memory.answer(id, oneOf((await context.body()).answer, ["yes", "no"])));
  }),
];
