import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { copied } from "./copied.js";
import { Markdown } from "./markdown.js";

afterEach(cleanup);
const copy = (text: string, sources = 0) => copied(render(<Markdown text={text} sources={sources} />).container.firstElementChild!);

describe("what is copied of an answer", () => {
  it("has no stars and no marks of its sources", () => {
    const { text, html } = copy("## Rent\n\nThe rent is **$1,240** [1]. Heating is included [2][3]\n\n- Due on the 1st [1, 2]\n- Paid by cheque\u00a0[4].\n\n| Month | Rent |\n|---|---:|\n| May | $1,240 [1] |", 4);
    expect(text).toBe("Rent\n\nThe rent is $1,240. Heating is included\n\n- Due on the 1st\n- Paid by cheque.\n\nMonth\tRent\nMay\t$1,240");
    expect(html).toContain("<p>The rent is <strong>$1,240</strong>. Heating is included</p><ul><li>Due on the 1st</li>");
    expect(html).not.toMatch(/\[\d|class=|style=|tabindex/);
  });

  it("keeps a number in brackets that is no source", () => {
    expect(copy("The Act [1985] applies [1]. See flat [12].", 1).text).toBe("The Act [1985] applies. See flat [12].");
    expect(copy("Take row[1] and [2].").text).toBe("Take row[1] and [2].");
  });

  it("numbers the steps as on the screen, with their points inside", () => {
    const steps = copy("1. Call\n   - by phone\n2. Send\n   - the form\n3. Wait");
    expect(steps.text).toBe("1. Call\n   - by phone\n2. Send\n   - the form\n3. Wait");
    expect(steps.html).toContain("<li>Call<ul><li>by phone</li></ul></li>");
    const apart = copy("1. Call\n\nThen wait.\n\n2. Send");
    expect(apart.text).toBe("1. Call\n\nThen wait.\n\n2. Send");
    expect(apart.html).toContain('<ol start="2"><li>Send</li></ol>');
    expect(copy("3. Three\n4. Four").text).toBe("3. Three\n4. Four");
  });

  it("keeps the lines of a paragraph, and those of a piece of code", () => {
    const end = copy("Best regards,\n**Anne**\n12 Pine <Road>");
    expect(end.text).toBe("Best regards,\nAnne\n12 Pine <Road>");
    expect(end.html).toBe("<p>Best regards,<br><strong>Anne</strong><br>12 Pine &lt;Road&gt;</p>");
    for (const fence of ["```", "~~~"]) expect(copy(`So:\n\n${fence}\nif a:\n    b()\nc()\n${fence}`).text).toBe("So:\n\nif a:\n    b()\nc()");
  });
});
