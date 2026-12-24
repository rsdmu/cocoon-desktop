import { blockText, recalculate, type Block, type CanvasDoc, type Cell, type Change, type ChangeSet, type Slide } from "@cocoon/shared";
import { both, doc, h, li, money, p, sum, text, type Ctx } from "./make.js";

export const FOLDER = "/Users/nadia/Documents/Bibliothèque";

export function letter(ctx: Ctx): { doc: CanvasDoc; changeSet: ChangeSet } {
  const { t } = ctx;
  const blocks: Block[] = [
    h("b_title", 1, t("Works at the Claire-Fontaine library", "Travaux à la bibliothèque Claire-Fontaine")),
    p("b_date", t("Saint-Aurèle, March 3", "Saint-Aurèle, le 3 mars")),
    p("b_hello", t("Dear members,", "Chères abonnées, chers abonnés,")),
    p("b_intro", t(
      "We are writing to inform you that works of a certain importance will be taking place in the building of the library during the course of the spring, and that they will have an impact on the services.",
      "La présente a pour but de vous informer que des travaux d’une certaine importance auront lieu dans le bâtiment de la bibliothèque au courant du printemps, et qu’ils auront un impact sur les services.",
    )),
    h("b_what", 2, t("What changes", "Ce qui change")),
    li("b_l1", t("The reading room is closed from March 17 to May 9.", "La salle de lecture est fermée du 17 mars au 9 mai.")),
    li("b_l2", t("The children’s section moves to the ground floor.", "La section jeunesse déménage au rez-de-chaussée.")),
    li("b_l3", t("Loans and returns continue at the Rue des Érables entrance.", "Les prêts et les retours se poursuivent à l’entrée de la rue des Érables.")),
    p("b_noise", t(
      "There may be noise. We are sorry about the noise that there may be.",
      "Il pourrait y avoir du bruit. Nous sommes désolés du bruit qu’il pourrait y avoir.",
    )),
    { id: "b_hours", type: "table", author: "source",
      headers: [t("Day", "Jour"), t("Usual hours", "Heures habituelles"), t("During the works", "Pendant les travaux")],
      rows: [
        [t("Monday to Friday", "Lundi au vendredi"), t("10 am – 8 pm", "10 h à 20 h"), t("12 pm – 6 pm", "12 h à 18 h")],
        [t("Saturday", "Samedi"), t("10 am – 5 pm", "10 h à 17 h"), t("10 am – 4 pm", "10 h à 16 h")],
        [t("Sunday", "Dimanche"), t("1 pm – 5 pm", "13 h à 17 h"), t("Closed", "Fermé")],
      ] },
    p("b_contact", [
      { text: t("For any question, write to ", "Pour toute question, écrivez à ") },
      { text: "biblio@saint-aurele.example", bold: true },
      { text: "." },
    ]),
    p("b_sign", t("Nadia Tremblay-Roy, head librarian", "Nadia Tremblay-Roy, bibliothécaire en chef")),
  ];
  const intro = p("b_intro", t(
    "From March 17 to May 9, we are renovating the library. It stays open, with shorter hours and a few changes described here.",
    "Du 17 mars au 9 mai, nous rénovons la bibliothèque. Elle reste ouverte, avec un horaire réduit et quelques changements décrits ici.",
  ), "cocoon");
  const moved = li("b_l2", t(
    "The children’s section moves to the ground floor, beside the lift.",
    "La section jeunesse déménage au rez-de-chaussée, à côté de l’ascenseur.",
  ), false, "cocoon");
  const online = p("b_online", t(
    "Digital books, newspapers and films stay available at any hour with your card number.",
    "Les livres, les journaux et les films numériques restent offerts à toute heure avec votre numéro de carte.",
  ), "cocoon");
  const at = (id: string) => blockText(blocks.find((b) => b.id === id)!);
  const change = (id: string, op: Change["op"], before: string, after: string, reason: string): Change => ({ id, op, before, after, reason, status: "pending" });
  return {
    doc: doc(ctx, "d_letter", t("Letter to members", "Lettre aux abonnés"), { kind: "text", blocks }, {
      sourcePath: `${FOLDER}/${t("Letter to members.docx", "Lettre aux abonnés.docx")}`, revision: 3, savedRevision: 3, updatedAt: ctx.ago(4),
      warnings: [both("One comment in the margin is not shown here. It stays in the file.", "Un commentaire en marge n’est pas montré ici. Il reste dans le fichier.")],
    }),
    changeSet: {
      id: "cs_letter", docId: "d_letter", sessionId: "s_letter", messageId: "m_letter_4", baseRevision: 3, createdAt: ctx.ago(4),
      summary: t("Shorter opening, clearer move, digital services added", "Ouverture plus courte, déménagement précisé, services numériques ajoutés"),
      changes: [
        change("c1", { op: "replace_block", blockId: "b_intro", block: intro }, at("b_intro"), blockText(intro), t("The dates come first.", "Les dates viennent en premier.")),
        change("c2", { op: "replace_block", blockId: "b_l2", block: moved }, at("b_l2"), blockText(moved), t("People with strollers ask where the lift is.", "Les gens avec une poussette demandent où est l’ascenseur.")),
        change("c3", { op: "delete_block", blockId: "b_noise" }, at("b_noise"), "", t("It says the same thing twice.", "Le paragraphe dit deux fois la même chose.")),
        change("c4", { op: "insert_block", afterId: "b_hours", block: online }, "", blockText(online), t("It shows what does not stop.", "On y voit ce qui ne s’arrête pas.")),
      ],
    },
  };
}

export function budget(ctx: Ctx): CanvasDoc {
  const { t } = ctx;
  const lines: Array<[string, number, number, number]> = [
    [t("Salaries", "Salaires"), 48200, 48200, 49650],
    [t("Books and subscriptions", "Livres et abonnements"), 12400, 9800, 11250],
    [t("Activities", "Animation"), 3150, 4275, 5600],
    [t("Building", "Bâtiment"), 6800, 7100, 18900],
    [t("Computers", "Informatique"), 2400, 2400, 3890],
    [t("Supplies", "Fournitures"), 940, 1120, 875],
  ];
  const planned = [147000, 34000, 12500, 30000, 9000, 3200];
  const totals = [0, 0, 0];
  const rows: Cell[][] = [[t("Item", "Poste"), t("January", "Janvier"), t("February", "Février"), t("March", "Mars"), t("Quarter", "Trimestre"), t("Planned", "Prévu"), t("Difference", "Écart")].map((one) => text(one, true))];
  lines.forEach(([name, ...months], i) => {
    const row = i + 2;
    const total = months.reduce((a, b) => a + b, 0);
    months.forEach((value, m) => { totals[m] += value; });
    rows.push([text(name), ...months.map(money), sum(`=SUM(B${row}:D${row})`, total), money(planned[i]), sum(`=F${row}-E${row}`, planned[i] - total)]);
  });
  const last = lines.length + 1;
  const quarter = totals.reduce((a, b) => a + b, 0);
  const allPlanned = planned.reduce((a, b) => a + b, 0);
  rows.push([
    text("Total", true),
    ...["B", "C", "D"].map((col, m) => sum(`=SUM(${col}2:${col}${last})`, totals[m], "currency", true)),
    sum(`=SUM(E2:E${last})`, quarter, "currency", true), sum(`=SUM(F2:F${last})`, allPlanned, "currency", true),
    sum(`=F${last + 1}-E${last + 1}`, allPlanned - quarter, "currency", true),
  ]);
  rows.push([text(t("Share spent", "Part dépensée")), text(""), text(""), text(""), sum(`=E${last + 1}/F${last + 1}`, quarter / allPlanned, "percent")]);
  return doc(ctx, "d_budget", t("Budget, first quarter", "Budget, premier trimestre"), {
    kind: "sheet",
    // The same calculation as the product, so that nothing moves at the first change.
    sheets: recalculate([
      { id: "sh_quarter", name: t("Quarter", "Trimestre"), rows, columnWidths: [200, 110, 110, 110, 120, 120, 120],
        charts: [{ id: "ch_months", type: "bar", title: t("Spending by item", "Dépenses par poste"), labelsRange: `A1:A${last}`, valuesRanges: [`E1:E${last}`, `F1:F${last}`] }] },
      { id: "sh_notes", name: "Notes", charts: [], columnWidths: [160, 420], rows: [
        [text(t("Item", "Poste"), true), text(t("Note", "Note"), true)],
        [text(t("Building", "Bâtiment")), text(t("First bill of the works, received March 12", "Première facture des travaux, reçue le 12 mars"))],
        [text(t("Activities", "Animation")), text(t("Reading club and spring break week", "Club de lecture et semaine de relâche"))],
      ] },
    ]),
  }, { sourcePath: `${FOLDER}/Budget T1.xlsx`, revision: 5, savedRevision: 4, canUndo: true, updatedAt: ctx.ago(95) });
}

export function briefing(ctx: Ctx): CanvasDoc {
  const { t } = ctx;
  const slides: Slide[] = [
    { id: "sl_1", layout: "title", title: t("The library during the works", "La bibliothèque pendant les travaux"), bullets: [t("Briefing for the council, March 10", "Séance d’information du conseil, 10 mars")], notes: t("Thank the council for the grant.", "Remercier le conseil pour la subvention."), author: "cocoon" },
    { id: "sl_2", layout: "content", title: t("Open every week, with shorter hours", "Ouverte chaque semaine, avec un horaire réduit"), bullets: [t("Loans and returns at Rue des Érables", "Prêts et retours rue des Érables"), t("Reading room closed for eight weeks", "Salle de lecture fermée huit semaines"), t("Digital services at any hour", "Services numériques à toute heure")], notes: t("Say that no staff hours are lost.", "Préciser qu’aucune heure de travail n’est perdue."), author: "cocoon" },
    { id: "sl_3", layout: "two_columns", title: t("What moves, what stays", "Ce qui bouge, ce qui reste"), bullets: [t("Children’s section: ground floor", "Section jeunesse : rez-de-chaussée"), t("Reading club: community centre", "Club de lecture : centre communautaire")], bulletsRight: [t("Loans and returns", "Prêts et retours"), t("Home delivery on Thursdays", "Livraison à domicile le jeudi")], notes: "", author: "user" },
    { id: "sl_4", layout: "chart", title: t("Spending stays within the plan", "Les dépenses restent dans le budget"), bullets: [], chart: { type: "bar", labels: [t("January", "Janvier"), t("February", "Février"), t("March", "Mars")], series: [{ name: t("Spent", "Dépensé"), values: [73890, 72895, 90165] }, { name: t("Planned", "Prévu"), values: [78000, 78000, 79700] }] }, notes: t("March includes the first bill of the works.", "Mars comprend la première facture des travaux."), author: "cocoon" },
    { id: "sl_5", layout: "table", title: t("Next dates", "Prochaines dates"), bullets: [], table: { headers: [t("Date", "Date"), t("Step", "Étape"), t("Who", "Qui")], rows: [[t("March 17", "17 mars"), t("Works begin", "Début des travaux"), "Olivier Gagné"], [t("April 14", "14 avril"), t("Mid-point visit", "Visite de mi-parcours"), "Nadia Tremblay-Roy"], [t("May 10", "10 mai"), t("Reopening", "Réouverture"), t("The whole team", "Toute l’équipe")]] }, notes: "", author: "cocoon" },
  ];
  return doc(ctx, "d_briefing", t("Council briefing", "Présentation au conseil"), { kind: "slides", slides }, { origin: "draft", revision: 7, savedRevision: 0, canUndo: true, updatedAt: ctx.ago(60 * 26) });
}

export function reply(ctx: Ctx): CanvasDoc {
  const { t } = ctx;
  return doc(ctx, "d_reply", t("Reply to Mr. Pelletier", "Réponse à M. Pelletier"), { kind: "email", email: {
    to: ["marc.pelletier@ecole-des-pins.example"], cc: ["olivier.gagne@saint-aurele.example"],
    subject: t("Re: School visit in April", "Rép. : Visite scolaire en avril"),
    blocks: [
      p("e_1", t("Hello Mr. Pelletier,", "Bonjour Monsieur Pelletier,"), "cocoon"),
      p("e_2", t("Your two groups are welcome on Thursday, April 24, at 9:30 am. Because of the works, we will meet at the Rue des Érables entrance.", "Vos deux groupes sont les bienvenus le jeudi 24 avril, à 9 h 30. En raison des travaux, nous vous accueillerons à l’entrée de la rue des Érables."), "cocoon"),
      p("e_3", t("Could you send us the number of children, and tell us if someone uses a wheelchair?", "Pourriez-vous nous envoyer le nombre d’enfants, et nous dire si quelqu’un se déplace en fauteuil roulant?"), "cocoon"),
      p("e_4", t("Kind regards,\nNadia Tremblay-Roy", "Cordialement,\nNadia Tremblay-Roy"), "cocoon"),
    ],
    replyTo: { from: "Marc Pelletier <marc.pelletier@ecole-des-pins.example>", subject: t("School visit in April", "Visite scolaire en avril"), date: ctx.ago(60 * 30), text: t("Hello,\n\nWould it still be possible to visit with two grade 3 groups in the week of April 21, despite the works?\n\nThank you,\nMarc Pelletier\nÉcole des Pins", "Bonjour,\n\nSerait-il toujours possible de vous visiter avec deux groupes de troisième année dans la semaine du 21 avril, malgré les travaux?\n\nMerci,\nMarc Pelletier\nÉcole des Pins") },
  } }, { origin: "draft", revision: 2, savedRevision: 0, canUndo: true, updatedAt: ctx.ago(60 * 28) });
}

export const reportPages = (ctx: Ctx): string[] => {
  const { t } = ctx;
  return [
    t("Building inspection report\nClaire-Fontaine library, Saint-Aurèle\n\nThe roof was visited on January 15. The membrane is at the end of its life on the north side, over about 140 square metres.\nNo water was seen inside the building.", "Rapport d’inspection du bâtiment\nBibliothèque Claire-Fontaine, Saint-Aurèle\n\nLe toit a été visité le 15 janvier. La membrane est en fin de vie du côté nord, sur environ 140 mètres carrés.\nAucune infiltration d’eau n’a été vue à l’intérieur."),
    t("Recommendations\n\n1. Replace the membrane on the north side before next winter.\n2. Add a second handrail to the main stairs.\n3. Check the lift each month during the works.", "Recommandations\n\n1. Remplacer la membrane du côté nord avant l’hiver prochain.\n2. Ajouter une deuxième main courante à l’escalier principal.\n3. Vérifier l’ascenseur chaque mois pendant les travaux."),
    t("Estimated costs\n\nMembrane: $38,500\nHandrail: $2,150\nLift checks: $900\nTotal before taxes: $41,550", "Coûts estimés\n\nMembrane : 38 500 $\nMain courante : 2 150 $\nVérifications de l’ascenseur : 900 $\nTotal avant taxes : 41 550 $"),
  ];
};
export const scanText = (ctx: Ctx): string => ctx.t(
  "INVOICE No. 2217\nToitures Belle-Rive inc.\nInspection of the roof, January 15\nAmount: $640.00\nPaid February 2",
  "FACTURE no 2217\nToitures Belle-Rive inc.\nInspection du toit, 15 janvier\nMontant : 640,00 $\nPayée le 2 février",
);

export function report(ctx: Ctx): CanvasDoc {
  return doc(ctx, "d_report", ctx.t("Inspection report", "Rapport d’inspection"), { kind: "source", mime: "application/pdf", pages: reportPages(ctx).map((words, i) => ({ number: i + 1, text: words, ocr: false })) },
    { sourcePath: `${FOLDER}/${ctx.t("Inspection report.pdf", "Rapport d’inspection.pdf")}`, updatedAt: ctx.ago(60 * 75) });
}
export function scan(ctx: Ctx): CanvasDoc {
  return doc(ctx, "d_scan", ctx.t("Scanned invoice 2217", "Facture 2217 numérisée"), { kind: "source", mime: "image/png", pages: [{ number: 1, text: scanText(ctx), ocr: true }] },
    { sourcePath: `${FOLDER}/${ctx.t("Invoice 2217.png", "Facture 2217.png")}`, updatedAt: ctx.ago(60 * 74),
      warnings: [both("The words of this scan were read by this computer. Check the numbers.", "Les mots de cette numérisation ont été lus par cet ordinateur. Vérifiez les chiffres.")] });
}
