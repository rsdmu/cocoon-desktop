/// <reference types="vite/client" />
import { useEffect, useState } from "react";
import type { CanvasDoc, SourcePage } from "@cocoon/shared";
import { client, useLocale } from "../../client/store.js";
import { hear, tell } from "../../app/areas.js";
import { ZoomContext } from "../../app/canvas/context.js";
import { SourceViewer } from "../../app/canvas/source/SourceViewer.js";
import { Toasts } from "@cocoon/kit";
import pdfEn from "../../../../../../examples/en/facility-report.pdf?url";
import pdfFr from "../../../../../../examples/fr/rapport-entretien.pdf?url";
import scanEn from "../../../../../../examples/en/scanned-invoice.png?url";
import scanFr from "../../../../../../examples/fr/facture-numerisee.png?url";

/**
 * ?area=source&show=pdf|scan|long|damaged|password|absent. `file=` opens any PDF this server can read.
 * `window.reveal(page, excerpt)` does what a source of the conversation does.
 */
const query = new URLSearchParams(location.search);
const show = query.get("show") ?? "pdf";

const TEXTS: Record<"en" | "fr", string> = {
  en: "FACILITY MAINTENANCE REPORT 2026\nSection 1: Heating Upgrade\nThe north wing heat pump reduced winter electricity demand by 38 percent.\nInspection certificate #HM-402 was signed on February 24, 2026.",
  fr: "RAPPORT D’ENTRETIEN 2026\nLa thermopompe de l’aile nord a réduit la demande d’électricité en hiver de 38 %.",
};

export default function SourceArea() {
  const locale = useLocale();
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(false);
  const image = show === "scan";
  const pages: SourcePage[] = [{ number: 1, text: TEXTS[locale], ocr: image }];
  if (show === "long") for (let n = 2; n <= 300; n += 1) pages.push({ number: n, text: TEXTS[locale], ocr: n % 7 === 0 });

  useEffect(() => {
    client().sourceUrl = async () => {
      if (show === "absent") throw new Error("absent");
      if (show === "damaged") return URL.createObjectURL(new Blob(["not a pdf"]));
      const own = query.get("file");
      const url = own ? `/@fs${own}` : image ? (locale === "fr" ? scanFr : scanEn) : locale === "fr" ? pdfFr : pdfEn;
      return URL.createObjectURL(await (await fetch(url)).blob());
    };
    Object.assign(window, { reveal: (page: number, excerpt?: string) => tell("reveal", { docId: "d1", page, excerpt }) });
    setReady(true);
    return hear("compose", () => document.getElementById("asked")?.focus());
  }, [image, locale]);

  const doc: CanvasDoc = {
    id: "d1", title: image ? "scanned-invoice.png" : "facility-report.pdf", origin: "file",
    sourcePath: "/Documents/facility-report.pdf", savedPath: null, revision: 1, savedRevision: 1,
    content: { kind: "source", mime: image ? "image/png" : "application/pdf", pages },
    warnings: [], createdAt: "2026-12-24T09:00:00Z", updatedAt: "2026-12-24T09:00:00Z", canUndo: false, canRedo: false,
  };
  if (!ready) return null;
  return (
    <ZoomContext.Provider value={{ zoom, setZoom }}>
      <div style={{ position: "fixed", inset: 0 }}>
        <SourceViewer doc={doc} sessionId="s1" changeSets={[]} readOnly />
      </div>
      <div style={{ position: "fixed", bottom: 12, left: 12 }}>
        <button type="button" onClick={() => setZoom((z) => z - 0.1)}>−</button>
        <output>{Math.round(zoom * 100)} %</output>
        <button type="button" onClick={() => setZoom((z) => z + 0.1)}>+</button>
        <input id="asked" aria-label="Asked" />
      </div>
      <Toasts />
    </ZoomContext.Provider>
  );
}
