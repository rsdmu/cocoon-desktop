import { expect, it } from "vitest";
import type { Block } from "@cocoon/shared";
import { answerFor, bodyFor } from "./copy.js";

it("copies the words safely, with their lists", () => {
  const blocks: Block[] = [
    { id: "1", type: "paragraph", runs: [{ text: "Hi <b>" , bold: true }], author: "user" },
    { id: "2", type: "list_item", ordered: true, indent: 0, runs: [{ text: "one" }], author: "user" },
    { id: "3", type: "list_item", ordered: true, indent: 0, runs: [{ text: "two" }], author: "user" },
  ];
  expect(bodyFor(blocks)).toEqual({ text: "Hi <b>\n\n1. one\n2. two", html: "<p><b>Hi &lt;b&gt;</b></p><ol><li>one</li><li>two</li></ol>" });
});
it("leaves the marks of the sources out of an answer, and its stars", () => {
  const answer = "## Rent\n\nThe rent is **$1,240** [1]. Heating is included [2][3]\n\n- Due on the 1st [1, 2]\n- Paid by cheque\u00a0[4].\n\n| Month | Rent |\n|---|---|\n| May | $1,240 [1] |";
  const { text, html } = answerFor(answer, true);
  expect(text).toBe("Rent\n\nThe rent is $1,240. Heating is included\n\n- Due on the 1st\n- Paid by cheque.\n\nMonth\tRent\nMay\t$1,240");
  expect(html).toContain("<b>$1,240</b>.");
  expect(html).not.toMatch(/\[\d/);
});
it("keeps « [1] » where no source was read", () => {
  expect(answerFor("Take row[1] and [2].", false).text).toBe("Take row[1] and [2].");
});
it("keeps the lines and the indents of a piece of code", () => {
  expect(answerFor("So:\n\n```\nif a:\n    b()\nc()\n```", false).text).toContain("if a:\n    b()\nc()");
});
