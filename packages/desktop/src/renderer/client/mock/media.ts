/** Files made on the spot, so that the mock needs no binary in the repository. */

const canUrl = typeof URL.createObjectURL === "function";
const urlOf = (blob: Blob): string => (canUrl ? URL.createObjectURL(blob) : "data:,");

/** A plain PDF, one text a page, in the encoding every reader knows. */
export function pdfUrl(pages: string[]): string {
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  for (const [i, page] of pages.entries()) {
    const lines = page.split("\n").flatMap((line) => wrap(line, 78));
    const body = lines.map((line, n) => `${n === 0 ? "/F1 18 Tf" : "/F1 11 Tf"} (${escape(line)}) Tj ${n === 0 ? 30 : 18} TL T*`).join("\n");
    const stream = `BT 72 710 Td\n${body}\nET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return urlOf(new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xff)], { type: "application/pdf" }));
}

const escape = (line: string): string => line.replace(/[’‘]/g, "'").replace(/[\u202f\u00a0]/g, " ").replace(/[–—]/g, "-").replace(/[\\()]/g, "\\$&");

function wrap(line: string, width: number): string[] {
  const out: string[] = [""];
  for (const word of line.split(" ")) {
    if (out[out.length - 1].length + word.length > width) out.push("");
    out[out.length - 1] += (out[out.length - 1] ? " " : "") + word;
  }
  return out;
}

/** A paper photographed a little askew. */
export async function scanUrl(text: string): Promise<string> {
  const canvas = canUrl ? document.createElement("canvas") : null;
  const pen = canvas?.getContext("2d");
  if (!canvas || !pen) return "data:,";
  canvas.width = 900;
  canvas.height = 1160;
  pen.fillStyle = "gainsboro";
  pen.fillRect(0, 0, 900, 1160);
  pen.translate(24, 8);
  pen.rotate(0.012);
  pen.fillStyle = "ivory";
  pen.fillRect(24, 24, 830, 1090);
  pen.fillStyle = "dimgray";
  text.split("\n").forEach((line, i) => {
    pen.font = i === 0 ? "bold 34px monospace" : "26px monospace";
    pen.fillText(line, 90, 140 + i * 62);
  });
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob ? urlOf(blob) : "data:,";
}

export function giveFile(name: string, content: string): void {
  if (!canUrl) return;
  const link = document.createElement("a");
  link.href = urlOf(new Blob([content], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
