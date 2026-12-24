import fs from "node:fs";
import path from "node:path";
import type { TaskShortcut } from "@cocoon/shared";

export interface BundledExample {
  id: string;
  titleEn: string;
  titleFr: string;
  shortcut: TaskShortcut;
  filePath: string;
  suggestedPromptEn: string;
  suggestedPromptFr: string;
}

interface ExampleDefinition {
  id: string;
  titleEn: string;
  titleFr: string;
  shortcut: TaskShortcut;
  relPathEn: string;
  relPathFr: string;
  suggestedPromptEn: string;
  suggestedPromptFr: string;
}

const EXAMPLE_DEFINITIONS: readonly ExampleDefinition[] = [
  {
    id: "email-citizen-inquiry",
    titleEn: "Reply to a citizen email",
    titleFr: "Répondre à un courriel citoyen",
    shortcut: "email",
    relPathEn: "en/citizen-inquiry.eml",
    relPathFr: "en/citizen-inquiry.eml",
    suggestedPromptEn:
      "Summarize this email and draft a polite, concise reply confirming our opening hours and next steps.",
    suggestedPromptFr:
      "Résumez ce courriel et rédigez une réponse polie et concise confirmant nos heures d'ouverture et les prochaines étapes.",
  },
  {
    id: "word-library-letter",
    titleEn: "Improve a Word letter",
    titleFr: "Améliorer une lettre Word",
    shortcut: "word",
    relPathEn: "en/library-renovation-letter.docx",
    relPathFr: "fr/avis-bibliotheque.docx",
    suggestedPromptEn:
      "Review this Word letter, tighten the opening paragraph for clarity, and highlight key dates in a summary list.",
    suggestedPromptFr:
      "Révisez cette lettre Word, clarifiez le paragraphe d'introduction et mettez les dates clés en évidence.",
  },
  {
    id: "excel-quarterly-budget",
    titleEn: "Review a quarterly budget spreadsheet",
    titleFr: "Analyser un budget trimestriel Excel",
    shortcut: "excel",
    relPathEn: "en/quarterly-budget.xlsx",
    relPathFr: "fr/budget-trimestriel.xlsx",
    suggestedPromptEn:
      "Check the totals in this budget workbook, list the largest expenses, and prepare a plain-language summary.",
    suggestedPromptFr:
      "Vérifiez les totaux de ce chiffrier budgétaire, listez les postes principaux et préparez un résumé clair.",
  },
  {
    id: "pptx-projects-briefing",
    titleEn: "Summarize a PowerPoint briefing",
    titleFr: "Résumer une présentation PowerPoint",
    shortcut: "powerpoint",
    relPathEn: "en/projects-briefing.pptx",
    relPathFr: "en/projects-briefing.pptx",
    suggestedPromptEn:
      "Summarize the main milestones from this slide deck and draft speaking notes for a 5-minute update.",
    suggestedPromptFr:
      "Résumez les jalons principaux de cette présentation et proposez des notes d'allocution pour un point de 5 minutes.",
  },
  {
    id: "docs-facility-pdf",
    titleEn: "Summarize a PDF report with citations",
    titleFr: "Résumer un rapport PDF avec citations",
    shortcut: "documents",
    relPathEn: "en/facility-report.pdf",
    relPathFr: "fr/rapport-entretien.pdf",
    suggestedPromptEn:
      "Summarize the urgent maintenance findings in this PDF report and include exact page citations.",
    suggestedPromptFr:
      "Résumez les constats d'entretien prioritaires de ce rapport PDF en indiquant les pages exactes.",
  },
  {
    id: "docs-scanned-invoice",
    titleEn: "Read text from a scanned invoice (OCR)",
    titleFr: "Extraire le texte d'une facture numérisée (OCR)",
    shortcut: "documents",
    relPathEn: "en/scanned-invoice.png",
    relPathFr: "fr/facture-numerisee.png",
    suggestedPromptEn:
      "Read this scanned invoice locally and extract the vendor name, invoice date, line items, and total amount.",
    suggestedPromptFr:
      "Lisez cette facture numérisée localement et extrayez le fournisseur, la date, les lignes et le montant total.",
  },
];

export function loadBundledExamples(
  examplesDir: string,
  locale: "en" | "fr",
): BundledExample[] {
  const results: BundledExample[] = [];
  for (const def of EXAMPLE_DEFINITIONS) {
    const preferredRel = locale === "fr" ? def.relPathFr : def.relPathEn;
    const fallbackRel = locale === "fr" ? def.relPathEn : def.relPathFr;
    const preferredPath = path.join(examplesDir, preferredRel);
    const fallbackPath = path.join(examplesDir, fallbackRel);

    const filePath = fs.existsSync(preferredPath)
      ? preferredPath
      : fs.existsSync(fallbackPath)
        ? fallbackPath
        : preferredPath;

    results.push({
      id: def.id,
      titleEn: def.titleEn,
      titleFr: def.titleFr,
      shortcut: def.shortcut,
      filePath,
      suggestedPromptEn: def.suggestedPromptEn,
      suggestedPromptFr: def.suggestedPromptFr,
    });
  }
  return results;
}
