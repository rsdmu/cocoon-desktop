import type { CanvasDoc } from "@cocoon/shared";
import { fence, numberSources } from "./context.js";
import { propose } from "./edit.js";
import { asksColour, namesInk, wantsTotals } from "./intent.js";
import { gather } from "./material.js";
import { generate, roomFor, system, wholeOnes, type Run } from "./run.js";
import { mended, sheetActs, writtenAgain, type SheetAct } from "./sheetActs.js";
import { unreadIn } from "./sheetRows.js";
import { totalsFor } from "./sheetTotals.js";
import { SheetWork, edgesOf, type Wrong } from "./sheetWork.js";
import { figures, numbersIn, sheetFor, sheetText } from "./sheets.js";
import { orderIn, voiceOf } from "./voice.js";
import { SAY, STEP } from "./words.js";

const notCounted = (run: Run, unread: string[]): string[] => (unread.length ? [SAY.notRead(run.locale, unread.slice(0, 8).join(", ") + (unread.length > 8 ? "…" : ""))] : []);

/** What was done that the eye may miss, and what was left out. */
function toldOf(run: Run, work: SheetWork): string[] {
  const { locale } = run;
  return [
    ...(work.refused ? [SAY.badFormula(locale, String(work.refused))] : []),
    ...notCounted(run, work.unread()),
    ...work.extents.map((area) => SAY.sorted(locale, area)),
    ...(work.last.size ? [SAY.putLast(locale, [...work.last].slice(0, 8).join(", ") + (work.last.size > 8 ? "…" : ""))] : []),
    ...work.unsorted.slice(0, 1).map((cell) => SAY.notSorted(locale, cell)),
    ...(work.moved.length ? [SAY.readsMoved(locale, work.moved.slice(0, 5).join(", ") + (work.moved.length > 5 ? "…" : ""))] : []),
    ...work.copies.map((name) => SAY.copied(locale, name)),
    ...work.coloured().map(({ fill, rows }) => SAY.coloured(locale, fill, rows.length ? SAY.rows(locale, String(rows.length), rows.join(", ")) : SAY.noRow(locale))),
    ...(asksColour(run.request) && namesInk(run.request) ? [SAY.threeColours(locale)] : []),
  ];
}

/** The model says what to do, one line for each thing; code does it for every row, and proposes it. */
export async function editSheet(run: Run, doc: CanvasDoc): Promise<void> {
  if (doc.content.kind !== "sheet" || !doc.content.sheets.length) return propose(run, doc, []);
  const { sheets } = doc.content;
  const sheet = sheetFor(sheets, run.input.selection, run.request);
  const voice = voiceOf(run, "cells");
  const totals = wantsTotals(run.input.text || run.request);
  if (totals) {
    const step = run.live.step("tool", STEP.calculating);
    const edits = totalsFor(sheet, totals, voice.locale);
    run.live.mark(step, "done");
    const unread = edits.flatMap(({ op }) => (op.op === "set_cells" ? op.cells.flatMap((c) => unreadIn(sheet, c.cell?.formula ?? "", false)) : []));
    return propose(run, doc, edits, edits.length ? notCounted(run, unread) : [SAY.noNumbers(run.locale)]);
  }
  const material = await gather(run);
  const step = run.live.step("write", STEP.editing(doc.title));
  const systemText = system(run, "cells", voice);
  const room = roomFor(systemText, run.request);
  const view = sheetText(sheet, run.request, Math.floor(room * (material.sources.length ? 0.6 : 1)));
  const numbered = numberSources(material.sources, run.request, Math.floor(room * 0.4));
  const picked = run.input.selection?.range ? `${voice.locale === "fr" ? "Cellules sélectionnées" : "Selected cells"}: ${run.input.selection.range.a1}` : "";
  const given = numbersIn([run.request, figures(sheets), ...numbered.passages.map((p) => p.text)].join("\n"));
  const asked = { role: "user" as const, content: orderIn(run, voice, [fence(doc.title, view.text), edgesOf(sheet, voice.locale), numbered.prompt, picked]) };
  let cut = false;
  const attempt = async (messages: Array<{ role: "user" | "assistant"; content: string }>, first: { acts: SheetAct[]; wrong: Wrong[] } = { acts: [], wrong: [] }) => {
    const full = wholeOnes(run, (await generate(run, systemText, messages, { making: "sheet" })).split("\n")).join("\n");
    cut ||= run.cut === true;
    const written = sheetActs(full);
    const told = first.wrong.map((w) => w.ref);
    const acts = mended(first.acts, written, told);
    const work = new SheetWork(sheets, sheet, given, voice.locale, writtenAgain(told, written), run.request);
    work.run(acts);
    return { full, acts, work, wrong: work.settle() };
  };
  let made = await attempt([asked]);
  // What does not work is told once, with the reason: only the faulty lines are written again.
  if (made.wrong.length) {
    const lines = made.wrong.map((w) => `${w.ref}: ${w.formula} → ${w.error}`).join("\n");
    const again = await attempt([asked, { role: "assistant", content: made.full }, { role: "user", content: SAY.wrongLines(voice.locale, lines) }], made);
    if (again.work.refused < made.work.refused) made = again;
  }
  run.live.mark(step, "done");
  run.cut = cut;
  run.live.mark(run.live.step("tool", STEP.calculating), "done");
  propose(run, doc, made.work.edits(), [
    ...toldOf(run, made.work),
    ...material.problems,
    ...(view.cut || numbered.cut.length ? [SAY.leftOut(run.locale, doc.title)] : []),
  ]);
}
