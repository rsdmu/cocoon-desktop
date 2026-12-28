/** The marks of the sources: read on the screen, and never copied. */
export const MARK = "ch-md-mark";
const KEPT = new Set(["href", "start"]);

const listed = (list: Element, indent: string): string =>
  [...list.children].map((item, i) => {
    const sign = list instanceof HTMLOListElement ? `${list.start + i}.` : "-";
    const inside = [...item.children].filter((one) => one.matches("ul, ol"));
    const own = [...item.childNodes].filter((one) => !inside.includes(one as Element)).map((one) => one.textContent).join("").trim();
    const deeper = `${indent}${" ".repeat(sign.length + 1)}`;
    return [`${indent}${sign} ${own.replace(/\n/g, `\n${deeper}`)}`, ...inside.map((one) => listed(one, deeper))].join("\n");
  }).join("\n");

function wordsOf(block: Element): string {
  if (block.matches("ul, ol")) return listed(block, "");
  if (block.matches("blockquote")) return [...block.children].map(wordsOf).join("\n\n");
  const rows = [...block.querySelectorAll("tr")];
  return rows.length ? rows.map((row) => [...row.children].map((cell) => cell.textContent).join("\t")).join("\n") : (block.textContent ?? "");
}

/** An answer as one sends it: what stands on the screen, with its numbers and its lines, without the marks of its sources. */
export function copied(answer: Element): { text: string; html: string } {
  const all = answer.cloneNode(true) as Element;
  for (const mark of all.querySelectorAll(`.${MARK}`)) mark.remove();
  const text = [...all.children].map(wordsOf).filter(Boolean).join("\n\n");
  for (const one of all.querySelectorAll("*")) for (const { name } of [...one.attributes]) if (!KEPT.has(name)) one.removeAttribute(name);
  // The lines of a paragraph are lines elsewhere too.
  for (const one of all.querySelectorAll("p, li, h3")) {
    for (const words of [...one.childNodes]) {
      const lines = words instanceof Text ? words.data.split("\n") : [];
      if (lines.length > 1) (words as Text).replaceWith(...lines.flatMap((line, i) => (i ? [document.createElement("br"), line] : [line])));
    }
  }
  return { text, html: all.innerHTML };
}
