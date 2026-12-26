import { useEffect, useState } from "react";
import type { Block, Change, ChangeSet } from "@cocoon/shared";
import { RailSlotContext, ZoomContext } from "../../app/canvas/context.js";
import { TextEditor } from "../../app/canvas/text/TextEditor.js";
import { actions, useChanges, useDoc, useLocale } from "../../client/store.js";
import { Toasts } from "@cocoon/kit";

/**
 * The text alone. `&state=empty`: a new draft. `&state=long`: 300 blocks. `&state=read`: only shown.
 * `&state=form`: answers that wait in the cells of a table. `&state=kinds`: every kind of block and of proposal. Else the letter of the invented office.
 */
export default function TextArea() {
  const query = new URLSearchParams(location.search);
  const state = query.get("state") ?? "";
  const [rail, setRail] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState(Number(query.get("zoom")) || 1);
  const [ready, setReady] = useState(false);
  const fr = useLocale() === "fr";
  const doc = useDoc("d_letter");
  const sets = useChanges("d_letter");
  const wide = window.innerWidth > 760;

  useEffect(() => {
    void actions.openSession("s_letter").catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!doc || ready || doc.content.kind !== "text") return;
    setReady(true);
    const next = state === "empty" ? [] : state === "long" ? long(fr) : state === "kinds" ? kinds(fr) : state === "form" ? form(fr) : null;
    if (!next) return;
    void actions.edit(doc.id, [
      ...doc.content.blocks.map((b) => ({ op: "delete_block" as const, blockId: b.id })),
      ...next.map((block, i) => ({ op: "insert_block" as const, afterId: next[i - 1]?.id ?? null, block })),
    ]);
  }, [doc, ready, state, fr]);
  if (!doc || !ready) return null;
  const room = { "--cv-room-left": wide ? "64px" : "8px", "--cv-room-right": "12px", "--cv-room-top": "64px", "--cv-room-bottom": "72px" };
  return (
    <RailSlotContext.Provider value={rail}>
      <ZoomContext.Provider value={{ zoom, setZoom }}>
        <div style={{ position: "relative", height: "100vh", background: "var(--ct-canvas)", ...room }}>
          <TextEditor doc={doc} sessionId="s_letter" changeSets={state === "kinds" ? [proposals(fr)] : state === "form" ? [answers(fr)] : state === "long" ? [] : sets} readOnly={state === "read"} />
          <div ref={setRail} style={{ position: "absolute", display: "flex", left: 12, ...(wide ? { top: 64, maxHeight: "calc(100% - 140px)" } : { bottom: 8, right: 12 }) }} />
          <Toasts />
        </div>
      </ZoomContext.Provider>
    </RailSlotContext.Provider>
  );
}

const line = (id: string, text: string, author: Block["author"] = "source"): Block => ({ id, type: "paragraph", runs: [{ text }], author });
const item = (id: string, text: string, indent = 0): Block => ({ id, type: "list_item", ordered: true, indent, runs: [{ text }], author: "source" });

function kinds(fr: boolean): Block[] {
  const t = (en: string, french: string) => (fr ? french : en);
  return [
    { id: "k_1", type: "heading", level: 1, runs: [{ text: t("Library works", "Travaux à la bibliothèque") }], author: "source" },
    line("k_2", t("The library will be closed for a period of approximately three weeks in March.", "La bibliothèque sera fermée pour une période d’environ trois semaines en mars.")),
    line("k_3", t("During this time, the staff will continue to answer the telephone.", "Pendant ce temps, le personnel continuera de répondre au téléphone."), "cocoon"),
    { id: "k_4", type: "heading", level: 2, runs: [{ text: t("What changes", "Ce qui change") }], author: "source" },
    item("k_5", t("Returns go to the town hall", "Les retours se font à la mairie")),
    item("k_6", t("Monday to Friday", "Du lundi au vendredi"), 1),
    item("k_7", t("Story time moves to the park", "L’heure du conte se tient au parc")),
    { id: "k_8", type: "quote", runs: [{ text: t("A library is a place that waits for you.", "Une bibliothèque est un lieu qui vous attend."), italic: true }], author: "source" },
    { id: "k_9", type: "table", headers: [t("Room", "Salle"), t("Closed from", "Fermée dès"), t("Cost", "Coût")], rows: [[t("Reading room", "Salle de lecture"), "3 mars", "12 400 $"], [t("Children", "Jeunesse"), "10 mars", "8 150 $"]], author: "source" },
    { id: "k_10", type: "image", assetId: "a_plan", alt: t("Plan of the ground floor", "Plan du rez-de-chaussée"), caption: t("The ground floor", "Le rez-de-chaussée"), author: "source" },
    line("k_11", t("Thank you for your patience and for your understanding during the works.", "Merci de votre patience et de votre compréhension pendant les travaux.")),
    line("k_12", t("The management", "La direction")),
  ];
}

function proposals(fr: boolean): ChangeSet {
  const t = (en: string, french: string) => (fr ? french : en);
  const table = kinds(fr)[8] as Extract<Block, { type: "table" }>;
  const change = (id: string, op: Change["op"], more: Partial<Change> = {}): Change => ({ id, op, before: "", after: "", status: "pending", ...more });
  return {
    id: "cs_kinds", docId: "d_letter", sessionId: "s_letter", messageId: "m", baseRevision: 1, summary: "", createdAt: new Date().toISOString(),
    changes: [
      change("c1", { op: "replace_block", blockId: "k_2", block: line("k_2", t("The library will be closed for about three weeks in March.", "La bibliothèque sera fermée environ trois semaines en mars."), "cocoon") }, { reason: t("Shorter.", "Plus court.") }),
      change("c2", { op: "insert_block", afterId: "k_7", block: { ...item("k_new", t("Books on loan are renewed by themselves", "Les prêts se renouvellent d’eux-mêmes")), author: "cocoon" } }),
      change("c3", { op: "delete_block", blockId: "k_8" }, { reason: t("It repeats the introduction.", "Elle répète l’introduction.") }),
      change("c4", { op: "replace_block", blockId: "k_9", block: { ...table, rows: [table.rows[0], [table.rows[1][0], "11 mars", "8 150 $"]] } }),
      change("c5", { op: "replace_block", blockId: "k_11", block: line("k_11", t("Thank you for your patience.", "Merci de votre patience."), "cocoon") }, { status: "stale" }),
      change("c6", { op: "replace_block", blockId: "k_4", block: { id: "k_4", type: "heading", level: 3, runs: [{ text: t("What changes", "Ce qui change") }], author: "cocoon" } }),
    ],
  };
}

function form(fr: boolean): Block[] {
  const t = (en: string, french: string) => (fr ? french : en);
  const rows = [[t("Phone", "Téléphone"), ""], [t("Address", "Adresse"), ""], [t("Date of birth", "Date de naissance"), "____ / __ / __"], [t("Signature", "Signature"), ""]];
  return [
    { id: "f_1", type: "heading", level: 1, runs: [{ text: t("Registration", "Inscription") }], author: "source" },
    { id: "f_2", type: "table", headers: [t("Name", "Nom"), ""], rows, author: "source" },
  ];
}

function answers(fr: boolean): ChangeSet {
  const t = (en: string, french: string) => (fr ? french : en);
  const one = (row: number, beside: string, text: string): Change =>
    ({ id: `a${row}`, op: { op: "set_table_cells", blockId: "f_2", cells: [{ row, col: 1, text }], beside }, before: `${beside} |`, after: `${beside} | ${text}`, status: "pending" });
  return {
    ...proposals(fr), id: "cs_form",
    changes: [one(0, t("Name", "Nom"), "Ana Roy"), one(1, t("Phone", "Téléphone"), "514 555-0199"), one(2, t("Address", "Adresse"), "12, rue des Ormes\nLaval"), one(3, t("Date of birth", "Date de naissance"), "1980 / 04 / 12")],
  };
}

function long(fr: boolean): Block[] {
  const words = fr ? "Le conseil a examiné la demande et propose de poursuivre les travaux au printemps. " : "The council reviewed the request and proposes to go on with the works in the spring. ";
  return Array.from({ length: 300 }, (_, i): Block => i % 12 === 0
    ? { id: `l_${i}`, type: "heading", level: 2, runs: [{ text: `Section ${i / 12 + 1}` }], author: "source" }
    : line(`l_${i}`, words.repeat(2 + (i % 3))));
}
