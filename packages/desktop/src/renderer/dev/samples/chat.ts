import type { Approval, ChatMessage, Difference, DocKind, ErrorCode, LocaleCode, SessionDetail } from "@cocoon/shared";

/** Invented conversations, for looking at the parts. */
export const CASES = ["answers", "working", "approval", "failed", "empty", "long", "compared", "same"] as const;
export type Case = (typeof CASES)[number];

export const WORDS: Record<LocaleCode, string> = {
  en: "The budget is **on track**. Three lines stand out:\n\n1. Rent goes up by 4 % in July.\n2. Travel is *under* its limit.\n3. Printing doubled since March.\n\n| Line | Planned | Spent |\n|---|---:|---:|\n| Rent | 14,400 | 14,400 |\n| Travel | 6,000 | 3,250 |\n| Printing | 900 | 1,820 |\n\nThe rules are in [the guide](https://example.org/guide).",
  fr: "Le budget est **sur la bonne voie**. Trois lignes ressortent\u00a0:\n\n1. Le loyer augmente de 4\u00a0% en juillet.\n2. Les déplacements sont *sous* leur limite.\n3. L’impression a doublé depuis mars.\n\n| Ligne | Prévu | Dépensé |\n|---|---:|---:|\n| Loyer | 14\u00a0400 | 14\u00a0400 |\n| Déplacements | 6\u00a0000 | 3\u00a0250 |\n| Impression | 900 | 1\u00a0820 |\n\nLes règles sont dans [le guide](https://example.org/guide).",
};

const at = "2026-12-24T09:00:00.000Z";

export function sampleSession(name: Case, id: string, locale: LocaleCode): SessionDetail {
  const fr = locale === "fr";
  let n = 0;
  const said = (role: "user" | "assistant", text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({
    id: `${id}-${(n += 1)}`, sessionId: id, role, text, createdAt: at, status: "done", steps: [], citations: [], attachments: [], ...more,
  });
  const step = (sid: string, en: string, french: string, status: "running" | "done" | "failed" | "waiting" = "done") =>
    ({ id: sid, kind: "read" as const, label: { en, fr: french }, status, startedAt: at });
  const doc = (docId: string, title: string, kind: DocKind) => ({ id: docId, title, kind, origin: "draft" as const, sourcePath: null, updatedAt: at, unsaved: true });
  const detail: SessionDetail = {
    id, title: fr ? "Budget du deuxième trimestre" : "Budget for the second quarter", createdAt: at, updatedAt: at, origin: "browser",
    pinned: false, running: name === "working", activeDocId: "sd", docs: [doc("sd", fr ? "Rapport trimestriel" : "Quarterly report", "text"), doc("sm", fr ? "Lettre au bailleur" : "Letter to the landlord", "text")],
    messages: [], changeSets: [], approvals: [],
  };
  const steps = [step("1", "Read budget.xlsx", "Lecture de budget.xlsx"), step("2", "Compared the quarters", "Comparaison des trimestres"), step("3", "Wrote the answer", "Rédaction de la réponse")];
  const ask = said("user", fr ? "Est-ce que le budget tient? Regarde le rapport et le classeur." : "Is the budget holding? Look at the report and the workbook.", {
    attachments: [{ kind: "file", path: "/b", name: "budget.xlsx" }, { kind: "folder", path: "/c", name: fr ? "Contrats" : "Contracts" }],
  });

  if (name === "answers") {
    const answer = said("assistant", WORDS[locale], {
      steps, citations: [
        { sourcePath: "/r", fileName: fr ? "rapport.pdf" : "report.pdf", location: "page 3", excerpt: "" },
        { sourcePath: "/b", fileName: "budget.xlsx", location: "Feuille1!B4:D9", excerpt: "" },
      ],
    });
    const change = said("assistant", fr ? "J’ai raccourci trois passages. Rien ne change avant votre accord." : "I shortened three passages. Nothing changes until you agree.", { changeSetId: `${id}-c`, docId: "sd" });
    detail.messages = [ask, answer,
      said("user", fr ? "Raccourcis ce passage." : "Make this shorter.", { selection: { docId: "sd", blockIds: ["b"], text: fr ? "Au cours du deuxième trimestre, l’équipe a poursuivi l’ensemble de ses activités" : "During the second quarter the team carried on with the whole of its activities" } }),
      change,
      said("user", fr ? "Écris aussi une lettre au bailleur." : "Also write a letter to the landlord."),
      said("assistant", fr ? "La lettre est prête." : "The letter is ready.", { docId: "sm" })];
    detail.changeSets = [{
      id: `${id}-c`, docId: "sd", sessionId: id, messageId: change.id, baseRevision: 1, summary: "", createdAt: at,
      changes: (["accepted", "pending", "pending", "pending"] as const).map((status, i) => ({ id: `${i}`, op: { op: "delete_block", blockId: `${i}` }, before: "", after: "", status })),
    }];
  } else if (name === "working") {
    detail.messages = [ask, said("assistant", "", { status: "streaming", steps: [steps[0], step("2", "Reading report.pdf", "Lecture de rapport.pdf", "running")] })];
  } else if (name === "approval") {
    const approval = (sid: string, messageId: string, more: Partial<Approval>): Approval => ({
      id: `${id}-${sid}`, sessionId: id, messageId, actionType: "send_email", connectorId: "google_workspace", title: fr ? "Courriel à Marie Tremblay" : "Email to Marie Tremblay",
      summary: "", targetDescription: "marie.tremblay@example.org", createdAt: at, expiresAt: new Date(Date.now() + 95_000).toISOString(), status: "pending",
      payloadPreview: fr ? "Bonjour Marie,\n\nVoici le budget du deuxième trimestre. Le loyer augmente de 4\u00a0% en juillet.\n\nMerci,\nRémi" : "Hello Marie,\n\nHere is the budget for the second quarter. The rent goes up by 4% in July.\n\nThank you,\nRémi",
      facts: [{ label: { en: "To", fr: "À" }, value: "marie.tremblay@example.org" }, { label: { en: "Subject", fr: "Objet" }, value: fr ? "Budget du T2" : "Q2 budget" }, { label: { en: "Attachment", fr: "Pièce jointe" }, value: "budget.xlsx (48 Ko)" }], ...more,
    });
    const answers = [1, 2, 3].map(() => said("assistant", fr ? "Le courriel est prêt." : "The email is ready."));
    detail.messages = answers;
    detail.approvals = [approval("1", answers[0].id, { status: "done" }), approval("2", answers[1].id, { status: "denied" }), approval("3", answers[2].id, {})];
  } else if (name === "failed") {
    const fail = (code: ErrorCode, en: string, french: string) => said("assistant", "", { status: "failed", error: { code, message: { en, fr: french } } });
    detail.messages = [ask, said("assistant", fr ? "Le budget est" : "The budget is", { status: "stopped", steps }),
      fail("connector_off", "Your email account is not connected.", "Votre compte de courriel n’est pas relié."),
      fail("offline", "The page could not be read.", "La page n’a pas pu être lue."),
      fail("model_missing", "", "")];
  } else if (name === "compared" || name === "same") {
    const [old, now] = fr ? ["Bail 2025.docx", "Bail 2026.docx"] : ["Lease 2025.docx", "Lease 2026.docx"];
    const cite = (fileName: string, location: string) => ({ sourcePath: `/${fileName}`, fileName, location, excerpt: "" });
    const [from, to] = [(p: number) => cite(old, `page ${p}`), (p: number) => cite(now, `page ${p}`)];
    const differences: Difference[] = name === "same" ? [] : fr ? [
      { id: "1", kind: "changed", say: "Le loyer augmente de 60 $ par mois.", before: "Le locataire paie un loyer mensuel de 1 240 $, le premier jour de chaque mois, par virement au compte du bailleur.", after: "Le locataire paie un loyer mensuel de 1 300 $, le premier jour de chaque mois, par virement au compte du bailleur.", from: from(1), to: to(1) },
      { id: "2", kind: "changed", say: "Vous devez prévenir trois mois avant de partir, au lieu de deux.", before: "Un avis écrit de deux mois est requis.", after: "Un avis écrit de trois mois est requis.", from: from(2), to: to(2) },
      { id: "3", kind: "added", say: "Les animaux ne sont plus permis.", before: "", after: "Aucun animal n’est permis dans le logement ni dans les espaces communs.", to: to(3) },
      { id: "4", kind: "removed", before: "Le bailleur fournit le chauffage et l’eau chaude.", after: "", from: from(3) },
      { id: "5", kind: "changed", before: "Le stationnement extérieur est inclus.", after: "Une place est offerte à l’arrière, au tarif affiché par le gestionnaire de l’immeuble.", from: from(4), to: to(4) },
      { id: "9", kind: "moved", before: "Le locataire assure ses biens.", after: "Le locataire assure ses biens.", from: from(2), to: to(5) },
      { id: "6", kind: "changed", before: "Fait à Laval, le 3 juin 2025.", after: "Fait à Laval, le 2 juin 2026.", from: from(5), to: to(5) },
      { id: "7", kind: "added", before: "", after: "Annexe B", to: to(6) },
      { id: "8", kind: "added", before: "", after: "Règlement de l’immeuble", to: to(6) },
    ] : [
      { id: "1", kind: "changed", say: "The rent goes up by $60 a month.", before: "The tenant pays a monthly rent of $1,240, on the first day of each month, by transfer to the landlord’s account.", after: "The tenant pays a monthly rent of $1,300, on the first day of each month, by transfer to the landlord’s account.", from: from(1), to: to(1) },
      { id: "2", kind: "changed", say: "You must give three months’ notice before you leave, instead of two.", before: "A written notice of two months is required.", after: "A written notice of three months is required.", from: from(2), to: to(2) },
      { id: "3", kind: "added", say: "Pets are no longer allowed.", before: "", after: "No animal is allowed in the dwelling or in the common areas.", to: to(3) },
      { id: "4", kind: "removed", before: "The landlord provides heating and hot water.", after: "", from: from(3) },
      { id: "5", kind: "changed", before: "Outdoor parking is included.", after: "One space is offered at the back, at the rate posted by the manager of the building.", from: from(4), to: to(4) },
      { id: "9", kind: "moved", before: "The tenant insures their belongings.", after: "The tenant insures their belongings.", from: from(2), to: to(5) },
      { id: "6", kind: "changed", before: "Signed in Laval on June 3, 2025.", after: "Signed in Laval on June 2, 2026.", from: from(5), to: to(5) },
      { id: "7", kind: "added", before: "", after: "Schedule B", to: to(6) },
      { id: "8", kind: "added", before: "", after: "Rules of the building", to: to(6) },
    ];
    const notes = name === "same" ? [{ en: "Two pictures were not compared.", fr: "Deux images n’ont pas été comparées." }] : [];
    const compared = { before: { sourcePath: `/${old}`, fileName: old }, after: { sourcePath: `/${now}`, fileName: now }, differences, notes };
    detail.messages = [
      said("user", fr ? "Qu’est-ce qui a changé?" : "What changed?", { attachments: [old, now].map((file) => ({ kind: "file" as const, path: `/${file}`, name: file })) }),
      said("assistant", name === "same" ? "" : fr ? "Le nouveau bail coûte plus cher et vous engage davantage." : "The new lease costs more and binds you more.", { compared }),
    ];
  } else if (name === "long") {
    detail.messages = Array.from({ length: 500 }, (_, i) => (i % 2 ? said("assistant", WORDS[locale], { steps }) : said("user", `${i / 2 + 1}. ${ask.text}`)));
  }
  return detail;
}
