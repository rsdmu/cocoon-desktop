import { useEffect, useMemo, useState } from "react";
import { cellText, newId, recalculate, type CanvasDoc, type Cell, type ChangeSet, type Sheet } from "@cocoon/shared";
import { SheetEditor } from "../../app/canvas/sheet/SheetEditor.js";
import { actions, client, useDoc, useLocale, useStore } from "../../client/store.js";
import { Toasts } from "@cocoon/kit";

const text = (value: string, bold = false): Cell => ({ value, bold, author: "source" });
const money = (value: number): Cell => ({ value, format: "currency", author: "source" });
const sum = (formula: string, format: Cell["format"] = "currency"): Cell => ({ value: null, formula, format, author: "source" });

/** A budget with formulas, an error and charts; a sheet of 20 000 rows; an empty one. */
function sheets(fr: boolean): Sheet[] {
  const names = fr
    ? ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin"]
    : ["January", "February", "March", "April", "May", "June"];
  const rows: Cell[][] = [
    [text(fr ? "Mois" : "Month", true), text(fr ? "Loyer" : "Rent", true), text(fr ? "Salaires" : "Salaries", true), text(fr ? "Total" : "Total", true), text(fr ? "Part" : "Share", true)],
    ...names.map((name, i): Cell[] => [
      text(name), money(2400), money(8200 + i * 350 - (i % 2) * 500), sum(`=SUM(B${i + 2}:C${i + 2})`), sum(`=D${i + 2}/D$8`, "percent"),
    ]),
    [text("Total", true), { ...sum("=SUM(B2:B7)"), bold: true }, { ...sum("=SUM(C2:C7)"), bold: true }, { ...sum("=SUM(D2:D7)"), bold: true }],
    [],
    [text(fr ? "Par poste" : "Per person"), sum("=D8/B12")],
  ];
  const long = Array.from({ length: 20_000 }, (_, i): Cell[] => [
    { value: i + 1 }, text(`${fr ? "Fournisseur" : "Supplier"} ${(i * 37) % 911}`), money(((i * 7919) % 100_000) / 100), sum(`=C${i + 1}*1.14975`),
  ]);
  return recalculate([
    {
      id: "budget", name: "Budget", rows, columnWidths: [132], charts: [
        { id: "c1", type: "bar", title: fr ? "Dépenses par mois" : "Spending by month", labelsRange: "A1:A7", valuesRanges: ["B1:B7", "C1:C7"] },
        { id: "c2", type: "line", title: "Total", labelsRange: "A1:A7", valuesRanges: ["D1:D7"] },
        { id: "c3", type: "pie", title: fr ? "Part de chaque mois" : "Share of each month", labelsRange: "A1:A7", valuesRanges: ["D1:D7"] },
      ],
    },
    { id: "long", name: fr ? "Factures" : "Invoices", rows: long, charts: [] },
    { id: "blank", name: fr ? "Notes" : "Notes", rows: [], charts: [] },
  ]);
}

function proposals(doc: CanvasDoc, sheet: Sheet, fr: boolean): ChangeSet {
  const change = (row: number, col: number, cell: Cell, reason: string) => ({
    id: newId("c"), op: { op: "set_cells" as const, sheetId: sheet.id, cells: [{ row, col, cell }] },
    before: cellText(sheet.rows[row]?.[col], fr ? "fr" : "en"), after: cellText(cell, fr ? "fr" : "en"), reason, status: "pending" as const,
  });
  return {
    id: "set", docId: doc.id, sessionId: "dev", messageId: "m", baseRevision: doc.revision, createdAt: doc.createdAt,
    summary: fr ? "Loyer corrigé" : "Rent corrected",
    changes: [
      change(3, 1, { value: 2550, format: "currency" }, fr ? "Le bail prévoit 2 550 $ dès mars." : "The lease says $2,550 from March."),
      change(4, 1, { value: 2550, format: "currency" }, fr ? "Même bail." : "Same lease."),
      change(9, 2, { value: 12, format: "number" }, fr ? "Nombre d’employés." : "Number of employees."),
      change(7, 4, { value: null, formula: "=SUM(E2:E7)", format: "percent" }, fr ? "Les parts font un tout." : "The shares make a whole."),
    ],
  };
}

/** The sheet alone, on the mock client. `&readonly=1`: seen from a phone that may not write. `&none=1`: no proposal. */
export default function SheetArea() {
  const fr = useLocale() === "fr";
  const query = useMemo(() => new URLSearchParams(location.search), []);
  const sessionId = useStore((s) => s.app?.sessions[0]?.id);
  const [id, setId] = useState<string | null>(null);
  const [set, setSet] = useState<ChangeSet | null>(null);
  const doc = useDoc(id);

  useEffect(() => {
    if (!sessionId) return;
    let here = true;
    void (async () => {
      const made = await client().openDoc(sessionId, { kind: "sheet", title: "Budget" });
      const first = made.content.kind === "sheet" ? made.content.sheets : [];
      const ready = sheets(fr);
      const full = await actions.edit(made.id, [
        ...ready.map((sheet) => ({ op: "add_sheet" as const, sheet })),
        ...first.map((one) => ({ op: "delete_sheet" as const, sheetId: one.id })),
      ]);
      if (!here) return;
      if (!query.has("none")) setSet(proposals(full, ready[0], fr));
      setId(made.id);
    })();
    return () => { here = false; };
  }, [sessionId, fr, query]);

  if (!doc) return null;
  return (
    <div style={{ position: "relative", height: "100%", background: "var(--ct-canvas)" }}>
      <SheetEditor doc={doc} sessionId={sessionId!} changeSets={set ? [set] : []} readOnly={query.has("readonly")} />
      <Toasts />
    </div>
  );
}
