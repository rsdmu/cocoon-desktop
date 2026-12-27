import type { DocSummary, LocaleCode, SessionSummary } from "@cocoon/shared";
import { tagOf } from "@cocoon/kit";
import { nights } from "../../i18n/index.js";

/** One path for all dark cells, run by run: no hairline between two cells at any size. */
export function qrPath(cells: boolean[][]): string {
  let path = "";
  cells.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x += 1;
      const width = x - start + 1;
      path += `M${start} ${y}h${width}v1h-${width}z`;
    }
  });
  return path;
}

/** « AB:CD:… », as phones write it, whatever the gateway sends. */
export function fingerprintPairs(fingerprint: string): string[] {
  const hex = fingerprint.replace(/^sha-?256[:/ ]*/i, "").replace(/[^0-9a-f]/gi, "").toUpperCase();
  return hex.match(/.{1,2}/g) ?? [];
}

/** « in 3 hours », « tomorrow », « on Jan 4, 2027 ». */
export function until(locale: LocaleCode, iso: string, now = Date.now()): string {
  const tag = tagOf(locale);
  const minutes = Math.max(1, Math.round((new Date(iso).getTime() - now) / 60000));
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  if (minutes < 60) return relative.format(minutes, "minute");
  if (minutes < 60 * 24) return relative.format(Math.round(minutes / 60), "hour");
  if (minutes < 60 * 24 * 7) return relative.format(nights(now, new Date(iso).getTime()), "day");
  return `${locale === "fr" ? "le" : "on"} ${new Intl.DateTimeFormat(tag, { dateStyle: "medium" }).format(new Date(iso))}`;
}

export function docOf(session: SessionSummary | undefined, docId: string | null): DocSummary | undefined {
  return docId ? session?.docs.find((doc) => doc.id === docId) : undefined;
}
