import type { Approval, CanvasDoc, ChangeSet, ChatMessage, RunStep, SessionDetail, SessionSummary } from "@cocoon/shared";
import * as docs from "./docs.js";
import { both, summaryOf, type Ctx } from "./make.js";

export function step(id: string, kind: RunStep["kind"], en: string, fr: string, at: string, detail?: string): RunStep {
  return { id, kind, label: both(en, fr), detail, status: "done", startedAt: at, endedAt: at };
}

export function message(sessionId: string, id: string, role: ChatMessage["role"], text: string, at: string, more: Partial<ChatMessage> = {}): ChatMessage {
  return { id, sessionId, role, text, createdAt: at, status: "done", steps: [], citations: [], attachments: [], ...more };
}

export interface Talk {
  details: SessionDetail[];
  docs: CanvasDoc[];
  changeSets: ChangeSet[];
}

export const summaryOfSession = ({ messages: _m, changeSets: _c, approvals: _a, ...summary }: SessionDetail): SessionSummary => summary;

export function talk(ctx: Ctx): Talk {
  const { t, ago } = ctx;
  const letter = docs.letter(ctx);
  const [budget, briefing, reply, report, scan] = [docs.budget(ctx), docs.briefing(ctx), docs.reply(ctx), docs.report(ctx), docs.scan(ctx)];
  const session = (id: string, title: string, minutes: number, held: CanvasDoc[], messages: ChatMessage[], more: Partial<SessionDetail> = {}): SessionDetail => ({
    id, title, createdAt: ago(minutes + 40), updatedAt: ago(minutes), origin: "desktop", pinned: false, running: false,
    activeDocId: held[0]?.id ?? null, docs: held.map(summaryOf), messages, changeSets: [], approvals: [], ...more,
  });
  const file = (d: CanvasDoc) => ({ kind: "file" as const, path: d.sourcePath!, name: d.sourcePath!.split("/").pop()! });
  const cite = (d: CanvasDoc, location: string, excerpt: string, confidence?: number) => ({ sourcePath: d.sourcePath!, fileName: file(d).name, location, excerpt, confidence });

  const approval: Approval = {
    id: "ap_reply", sessionId: "s_reply", messageId: "m_reply_4", actionType: "send_email", connectorId: "google_workspace", status: "pending",
    title: t("Send this email", "Envoyer ce courriel"), summary: t("Reply about the school visit on April 24", "Réponse au sujet de la visite scolaire du 24 avril"),
    targetDescription: "marc.pelletier@ecole-des-pins.example",
    payloadPreview: reply.content.kind === "email" ? reply.content.email.blocks.map((b) => ("runs" in b ? b.runs.map((r) => r.text).join("") : "")).join("\n\n") : "",
    createdAt: ago(3), expiresAt: ago(-27),
    facts: [
      { label: both("From", "De"), value: "nadia.tremblay-roy@saint-aurele.example" },
      { label: both("To", "À"), value: "marc.pelletier@ecole-des-pins.example" },
      { label: both("Copy", "Copie"), value: "olivier.gagne@saint-aurele.example" },
      { label: both("Subject", "Objet"), value: t("Re: School visit in April", "Rép. : Visite scolaire en avril") },
    ],
  };

  const details: SessionDetail[] = [
    session("s_letter", t("Letter about the library works", "Lettre sur les travaux de la bibliothèque"), 4, [letter.doc], [
      message("s_letter", "m_letter_1", "user", t("Read this letter. What is hard to understand for a member?", "Lisez cette lettre. Qu’est-ce qui est difficile à comprendre pour une personne abonnée?"), ago(12), { attachments: [file(letter.doc)] }),
      message("s_letter", "m_letter_2", "assistant", t("The first paragraph is long and gives no date. A reader must go to the list to learn that the works last from March 17 to May 9.\n\nTwo smaller things:\n\n- The paragraph about noise says the same thing twice.\n- Nothing says that **digital services continue**.", "Le premier paragraphe est long et ne donne aucune date. Il faut se rendre à la liste pour apprendre que les travaux durent du 17 mars au 9 mai.\n\nDeux détails :\n\n- Le paragraphe sur le bruit dit deux fois la même chose.\n- Rien n’indique que **les services numériques continuent**."), ago(11), {
        docId: "d_letter", steps: [step("st1", "read", "Read the letter", "Lecture de la lettre", ago(12), t("1 page, 12 passages", "1 page, 12 passages"))],
        citations: [cite(letter.doc, t("paragraph 4", "paragraphe 4"), t("works of a certain importance will be taking place", "des travaux d’une certaine importance auront lieu"))],
      }),
      message("s_letter", "m_letter_3", "user", t("Fix all that, and keep it short.", "Corrigez tout cela, et gardez la lettre courte."), ago(5)),
      message("s_letter", "m_letter_4", "assistant", t("I propose four changes: the dates in the first sentence, the place of the children’s section, one paragraph less, and a line on digital services. Look at them in the letter; nothing changes until you accept.", "Je propose quatre changements : les dates dans la première phrase, l’endroit de la section jeunesse, un paragraphe de moins et une ligne sur les services numériques. Regardez-les dans la lettre; rien ne change avant que vous acceptiez."), ago(4), {
        docId: "d_letter", changeSetId: "cs_letter",
        steps: [step("st2", "read", "Read the letter again", "Relecture de la lettre", ago(5)), step("st3", "write", "Wrote four proposals", "Rédaction de quatre propositions", ago(4))],
      }),
    ], { pinned: true, changeSets: [letter.changeSet] }),
    session("s_reply", t("Reply to the École des Pins", "Réponse à l’École des Pins"), 3, [reply], [
      message("s_reply", "m_reply_1", "user", t("Answer Marc Pelletier: yes for April 24 at 9:30.", "Répondez à Marc Pelletier : oui pour le 24 avril à 9 h 30."), ago(20), { attachments: [{ kind: "connector", connectorId: "google_workspace", name: t("School visit in April", "Visite scolaire en avril"), itemId: "g_mail_1" }] }),
      message("s_reply", "m_reply_2", "assistant", t("The reply is ready beside. I mention the Rue des Érables entrance because of the works.", "La réponse est prête à côté. J’y indique l’entrée de la rue des Érables, en raison des travaux."), ago(19), { docId: "d_reply", steps: [step("st4", "connector", "Read one email in Google", "Lecture d’un courriel dans Google", ago(20)), step("st5", "write", "Wrote the reply", "Rédaction de la réponse", ago(19))] }),
      message("s_reply", "m_reply_3", "user", t("Send it.", "Envoyez-le."), ago(4)),
      message("s_reply", "m_reply_4", "assistant", t("Here is exactly what will leave. I wait for your yes.", "Voici exactement ce qui partira. J’attends votre accord."), ago(3), { docId: "d_reply", approvalId: "ap_reply", steps: [{ ...step("st6", "approval", "Waiting for your answer", "En attente de votre réponse", ago(3)), status: "waiting", endedAt: undefined }] }),
    ], { approvals: [approval] }),
    session("s_budget", t("First quarter budget", "Budget du premier trimestre"), 95, [budget], [
      message("s_budget", "m_budget_1", "user", t("Add the quarter, the difference with the plan, and a chart.", "Ajoutez le trimestre, l’écart avec le budget prévu et un graphique."), ago(100), { attachments: [file(budget)] }),
      message("s_budget", "m_budget_2", "assistant", t("Done. You spent $236,950 of the $235,700 planned. The building is $2,800 over, because of the first bill of the works.", "C’est fait. Vous avez dépensé 236 950 $ sur les 235 700 $ prévus. Le bâtiment dépasse de 2 800 $, en raison de la première facture des travaux."), ago(95), { docId: "d_budget", steps: [step("st7", "read", "Read the sheet", "Lecture de la feuille", ago(99)), step("st8", "tool", "Calculated the totals", "Calcul des totaux", ago(96))], citations: [cite(budget, `${t("Quarter", "Trimestre")}!E5`, t("Building, quarter: $32,800", "Bâtiment, trimestre : 32 800 $"))] }),
    ]),
    session("s_briefing", t("Council briefing", "Présentation au conseil"), 60 * 26, [briefing], [
      message("s_briefing", "m_brief_1", "user", t("Make five slides for the council from the letter and the budget.", "Faites cinq diapositives pour le conseil à partir de la lettre et du budget."), ago(60 * 27), { attachments: [file(letter.doc), file(budget)] }),
      message("s_briefing", "m_brief_2", "assistant", t("The five slides are beside, with notes to say aloud on three of them.", "Les cinq diapositives sont à côté, avec des notes à dire à voix haute pour trois d’entre elles."), ago(60 * 26), { docId: "d_briefing", steps: [step("st9", "read", "Read two files", "Lecture de deux fichiers", ago(60 * 27)), step("st10", "write", "Wrote five slides", "Rédaction de cinq diapositives", ago(60 * 26))] }),
    ]),
    session("s_report", t("Roof inspection report", "Rapport d’inspection du toit"), 60 * 74, [report, scan], [
      message("s_report", "m_report_1", "user", t("What must be done before winter, and what does it cost?", "Que faut-il faire avant l’hiver, et combien cela coûte-t-il?"), ago(60 * 75), { attachments: [file(report), file(scan)] }),
      message("s_report", "m_report_2", "assistant", t("Replace the membrane on the north side, about 140 square metres, for $38,500 before taxes. The inspection itself, $640, is already paid.", "Il faut remplacer la membrane du côté nord, environ 140 mètres carrés, pour 38 500 $ avant taxes. L’inspection elle-même, 640 $, est déjà payée."), ago(60 * 74), {
        docId: "d_report",
        steps: [step("st11", "read", "Read the report", "Lecture du rapport", ago(60 * 75), t("3 pages", "3 pages")), step("st12", "tool", "Read the words of the scan", "Lecture des mots de la numérisation", ago(60 * 75))],
        citations: [
          cite(report, t("page 2, line 3", "page 2, ligne 3"), t("Replace the membrane on the north side before next winter.", "Remplacer la membrane du côté nord avant l’hiver prochain.")),
          cite(report, t("page 3, line 3", "page 3, ligne 3"), t("Membrane: $38,500", "Membrane : 38 500 $")),
          cite(scan, t("page 1, line 4", "page 1, ligne 4"), t("Amount: $640.00", "Montant : 640,00 $"), 0.91),
        ],
      }),
    ]),
    session("s_empty", t("New conversation", "Nouvelle conversation"), 60 * 98, [], [], { origin: "browser" }),
  ];
  return { details, docs: [letter.doc, budget, briefing, reply, report, scan], changeSets: [letter.changeSet] };
}
