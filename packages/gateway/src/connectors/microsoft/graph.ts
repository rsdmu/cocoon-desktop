import { htmlToText } from "../html.js";
import { record, text } from "../http.js";
import { tidy } from "../text.js";

/** What the answers of Graph have in common. */

/** Graph wants its `$` names as they are, so `URLSearchParams` does not fit. */
export const query = (values: Record<string, string>): string =>
  Object.entries(values).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");

export const person = (value: unknown): string => {
  const { name, address } = record(record(value).emailAddress);
  return text(name) && text(address) ? `${text(name)} <${text(address)}>` : text(address) || text(name);
};

/** The words of a body, which some mailboxes give as HTML even when asked for text. */
export function bodyWords(body: unknown): string {
  const { contentType, content } = record(body);
  return text(contentType).toLowerCase() === "html" ? htmlToText(text(content)).text : tidy(text(content));
}
