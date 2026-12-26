import type { Citation, DocContent } from "@cocoon/shared";
import { blockText, pagesNow } from "@cocoon/shared";

/** Plain words with the place of each: « page 3 », « paragraph 5 », « Budget!B4 ». */
const letters = (col: number): string => (col >= 26 ? letters(Math.floor(col / 26) - 1) : "") + String.fromCharCode(65 + (col % 26));

export function wordsOf(content: DocContent): Array<{ location: string; text: string }> {
  if (content.kind === "text") {
    return content.blocks.map((b, i) => ({ location: `${b.type === "table" ? "table, block" : "paragraph"} ${i + 1}`, text: blockText(b) }));
  }
  if (content.kind === "source") {
    return pagesNow(content).map((p) => ({ location: `page ${p.number}`, text: p.text }));
  }
  if (content.kind === "slides") {
    return content.slides.map((s, i) => ({
      location: `slide ${i + 1}`,
      text: [
        s.title,
        ...s.bullets,
        ...(s.bulletsRight ?? []),
        ...(s.table ? [s.table.headers, ...s.table.rows].map((r) => r.join(" | ")) : []),
        ...(s.chart ? s.chart.series.map((x) => `${x.name}: ${s.chart!.labels.map((l, k) => `${l} ${x.values[k] ?? ""}`).join("; ")}`) : []),
        ...(s.notes ? [`Notes: ${s.notes}`] : []),
      ].join("\n"),
    }));
  }
  if (content.kind === "email") {
    const { email } = content;
    const reply = email.replyTo;
    return reply
      ? [{ location: "email", text: `From: ${reply.from}\nDate: ${reply.date}\nSubject: ${reply.subject}\n\n${reply.text}` }]
      : [{ location: "email", text: `To: ${email.to.join(", ")}\nSubject: ${email.subject}\n\n${email.blocks.map(blockText).join("\n")}` }];
  }
  return content.sheets.flatMap((sheet) =>
    sheet.rows.flatMap((row, r) => {
      const last = row.findLastIndex((c) => c.value !== null || c.error);
      if (last < 0) return [];
      const text = row.slice(0, last + 1).map((c) => `${c.error ?? c.value ?? ""}${c.formula ? ` (${c.formula})` : ""}`).join(" | ");
      return [{ location: `${sheet.name}!A${r + 1}:${letters(last)}${r + 1}`, text }];
    }),
  );
}

export function citationsOf(places: Array<{ location: string; text: string }>, sourcePath: string, fileName: string): Citation[] {
  return places
    .filter((p) => p.text.trim())
    .slice(0, 400)
    .map((p) => ({ sourcePath, fileName, location: p.location, excerpt: p.text.replace(/\s+/g, " ").trim().slice(0, 360) }));
}
