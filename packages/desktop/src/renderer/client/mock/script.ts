import { blockText, newId, type CanvasDoc, type Change, type DocOp, type LocaleCode, type RunStep } from "@cocoon/shared";
import { blocksOf } from "../edits/ops.js";
import { both } from "./fixtures/make.js";

type Proposal = { op: DocOp; before: string; after: string; reason: string };

/** What the invented assistant does with a message: some steps, some words, then proposals. */
interface Play {
  steps: Array<Pick<RunStep, "kind" | "label" | "detail">>;
  words: string;
  changes: Change[];
  summary: string;
}

export function play(locale: LocaleCode, doc: CanvasDoc | null, request: string): Play {
  const t = (en: string, fr: string) => (locale === "fr" ? fr : en);
  const read = { kind: "read" as const, label: both("Read the work beside", "Lecture du travail à côté"), detail: doc?.title };
  const think = { kind: "think" as const, label: both("Thought about your request", "Réflexion sur votre demande") };
  const write = { kind: "write" as const, label: both("Wrote the proposals", "Rédaction des propositions") };
  const changes = doc ? proposals(doc, t).map((one): Change => ({ id: newId("c"), ...one, status: "pending" })) : [];
  if (!doc) {
    return {
      steps: [think, { kind: "write", label: both("Wrote a first version", "Rédaction d’une première version") }], changes, summary: "",
      words: t(
        `Here is a first version, on the left. I started from your words: “${short(request)}”.\n\nTell me who will read it, and I will adjust the tone. You can also change it by hand.`,
        `Voici une première version, à gauche. Je suis parti de vos mots : « ${short(request)} ».\n\nDites-moi à qui elle s’adresse et j’ajusterai le ton. Vous pouvez aussi la modifier à la main.`,
      ),
    };
  }
  if (!changes.length) {
    return { steps: [read, think], changes, summary: "", words: t(
      "I read it from start to end. The main points are these:\n\n- The north side of the roof must be redone before winter.\n- The whole costs about **$41,550** before taxes.\n- The lift is to be checked each month.",
      "J’ai tout lu, du début à la fin. L’essentiel :\n\n- Le côté nord du toit est à refaire avant l’hiver.\n- Le tout coûte environ **41 550 $** avant taxes.\n- L’ascenseur est à vérifier chaque mois.",
    ) };
  }
  return {
    steps: [read, think, write], changes,
    summary: t("Small corrections", "Petites corrections"),
    words: t(
      `I propose ${changes.length === 1 ? "one change" : `${changes.length} changes`}. ${changes.length === 1 ? "It is" : "They are"} marked in the work on the left, with the reason beside. Nothing changes until you accept.`,
      `Je propose ${changes.length === 1 ? "un changement" : `${changes.length} changements`}. ${changes.length === 1 ? "Il est marqué" : "Ils sont marqués"} dans le travail à gauche, avec la raison à côté. Rien ne change avant que vous acceptiez.`,
    ),
  };
}

const short = (words: string): string => (words.length > 80 ? `${words.slice(0, 77)}…` : words);

function proposals(doc: CanvasDoc, t: (en: string, fr: string) => string): Proposal[] {
  const { content } = doc;
  if (content.kind === "text" || content.kind === "email") {
    const blocks = blocksOf(content);
    const target = blocks.find((b) => b.type === "paragraph" && blockText(b).length > 60) ?? blocks.find((b) => b.type === "paragraph");
    const last = blocks.at(-1);
    const added = { id: newId("b"), type: "paragraph" as const, author: "cocoon" as const, runs: [{ text: t("Thank you for your patience.", "Merci de votre patience.") }] };
    const out: Proposal[] = [];
    if (target && target.type === "paragraph") {
      const before = blockText(target);
      const after = `${before.split(/(?<=[.!?])\s/)[0]} ${t("The team is there to help you.", "L’équipe est là pour vous aider.")}`;
      out.push({ op: { op: "replace_block", blockId: target.id, block: { ...target, author: "cocoon", runs: [{ text: after }] } }, before, after, reason: t("One idea is enough here.", "Une seule idée suffit ici.") });
    }
    out.push({ op: { op: "insert_block", afterId: last?.id ?? null, block: added }, before: "", after: blockText(added), reason: t("A kind word to end.", "Un mot aimable pour finir.") });
    return out;
  }
  if (content.kind === "sheet") {
    const sheet = content.sheets[0];
    if (!sheet) return [];
    const row = sheet.rows.length;
    const label = t("Average for a month", "Moyenne par mois");
    const formula = row > 2 ? `=AVERAGE(B${row - 1}:D${row - 1})` : "=1+1";
    return [{ op: { op: "set_cells", sheetId: sheet.id, cells: [{ row, col: 0, cell: { value: label, author: "cocoon" } }, { row, col: 4, cell: { value: null, formula, format: "currency", author: "cocoon" } }] }, before: "", after: `${label}: ${formula}`, reason: t("It helps to plan the next quarter.", "Cela aide à prévoir le prochain trimestre.") }];
  }
  if (content.kind === "slides") {
    const slide = content.slides.find((one) => one.layout === "content") ?? content.slides[0];
    if (!slide) return [];
    const bullets = [...slide.bullets.slice(0, 2), t("Reopening on May 10", "Réouverture le 10 mai")];
    return [{ op: { op: "replace_slide", slideId: slide.id, slide: { ...slide, bullets, author: "cocoon" } }, before: slide.bullets.join("\n"), after: bullets.join("\n"), reason: t("The council will ask for this date.", "Le conseil demandera cette date.") }];
  }
  return [];
}
