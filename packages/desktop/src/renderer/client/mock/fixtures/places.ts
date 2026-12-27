import type {
  AppState, Connector, ConnectorItem, Device, DiagnosticsInfo, EditReceipt, Example, FileGrant, HistoryEntry, ModelReadinessStatus,
  MemoryLine, Plugin, UpdateStatus, WordStatus,
} from "@cocoon/shared";
import { FOLDER } from "./docs.js";
import { both, type Ctx } from "./make.js";

export function connectors(ctx: Ctx): Connector[] {
  return [
    {
      id: "google_workspace", name: "Google", state: "on", account: "nadia.tremblay-roy@saint-aurele.example", readOnly: false,
      description: both("Gmail, Drive and Calendar", "Gmail, Drive et Agenda"), hosts: ["accounts.google.com", "gmail.googleapis.com", "www.googleapis.com"],
      capabilities: [
        { id: "mail.read", label: both("Read emails you point to", "Lire les courriels que vous indiquez"), access: "read", enabled: true },
        { id: "files.read", label: both("Read files in Drive", "Lire les fichiers dans Drive"), access: "read", enabled: true },
        { id: "calendar.read", label: both("Read your calendar", "Lire votre agenda"), access: "read", enabled: false },
        { id: "mail.send", label: both("Send an email", "Envoyer un courriel"), access: "write", enabled: true },
        { id: "files.upload", label: both("Put a file in Drive", "Déposer un fichier dans Drive"), access: "write", enabled: false },
      ],
      lastUsedAt: ctx.ago(20),
    },
    {
      id: "microsoft_365", name: "Microsoft 365", state: "signing_in", readOnly: true,
      description: both("Outlook, OneDrive and Calendar", "Outlook, OneDrive et Calendrier"), hosts: ["login.microsoftonline.com", "graph.microsoft.com"],
      capabilities: [
        { id: "mail.read", label: both("Read emails you point to", "Lire les courriels que vous indiquez"), access: "read", enabled: true },
        { id: "files.read", label: both("Read files in OneDrive", "Lire les fichiers dans OneDrive"), access: "read", enabled: true },
        { id: "mail.send", label: both("Send an email", "Envoyer un courriel"), access: "write", enabled: false },
      ],
      signIn: { url: "https://microsoft.com/devicelogin", code: "HK4T-9QWP", expiresAt: ctx.ago(-14) },
      setup: [
        { key: "clientId", label: both("Application number", "Numéro d’application"), help: both("Your administrator can give it to you.", "La personne qui administre vos comptes peut vous le donner."), secret: false, required: true, filled: true },
        { key: "tenant", label: both("Organization", "Organisation"), help: both("For example saint-aurele.example. Leave it empty for any account.", "Par exemple saint-aurele.example. Laissez vide pour tout compte."), secret: false, required: false, filled: true },
      ],
    },
    {
      id: "browser", name: ctx.t("Web pages", "Pages Web"), state: "off", readOnly: true,
      description: both("Read a page whose address you give", "Lire une page dont vous donnez l’adresse"), hosts: [],
      capabilities: [{ id: "page.read", label: both("Read a page", "Lire une page"), access: "read", enabled: true }],
    },
  ];
}

export function connectorItems(ctx: Ctx): ConnectorItem[] {
  const { t, ago } = ctx;
  const item = (connectorId: ConnectorItem["connectorId"], id: string, kind: ConnectorItem["kind"], title: string, subtitle: string, minutes: number): ConnectorItem => ({ id, connectorId, kind, title, subtitle, date: ago(minutes) });
  return [
    item("google_workspace", "g_mail_1", "email", t("School visit in April", "Visite scolaire en avril"), "Marc Pelletier", 60 * 30),
    item("google_workspace", "g_mail_2", "email", t("Delivery of the shelves", "Livraison des étagères"), "Olivier Gagné", 60 * 49),
    item("google_workspace", "g_mail_3", "email", t("Minutes of the February meeting", "Procès-verbal de la réunion de février"), "Fatou Diallo", 60 * 120),
    item("google_workspace", "g_file_1", "file", t("Works calendar", "Calendrier des travaux"), t("Sheet, shared by Olivier Gagné", "Feuille, partagée par Olivier Gagné"), 60 * 52),
    item("google_workspace", "g_file_2", "file", t("Reading club, spring", "Club de lecture, printemps"), "Document", 60 * 200),
    item("google_workspace", "g_event_1", "event", t("Council meeting", "Réunion du conseil"), t("Town hall, room 2", "Hôtel de ville, salle 2"), -60 * 72),
    item("microsoft_365", "m_mail_1", "email", t("Grant: last document", "Subvention : dernier document"), "Service de la culture", 60 * 26),
    item("microsoft_365", "m_file_1", "file", t("Staff schedule.xlsx", "Horaire du personnel.xlsx"), "OneDrive", 60 * 90),
  ];
}

export function plugins(ctx: Ctx): Plugin[] {
  const make = (id: string, name: [string, string], description: [string, string], more: Partial<Plugin> = {}, manifest: Partial<Plugin["manifest"]> = {}): Plugin => ({
    id, source: "bundled", enabled: true, state: "ready", tools: [], settingsValues: {}, installedAt: ctx.ago(60 * 24 * 20),
    manifest: {
      manifestVersion: 1, id, name: both(...name), version: "1.0.0", description: both(...description), author: "Cocoon", license: "Apache-2.0",
      permissions: { network: [], files: "none", externalActions: [] }, ...manifest,
    },
    ...more,
  });
  const command = (id: string, title: [string, string], description: [string, string], prompt: [string, string], appliesTo: Array<"text" | "email" | "sheet" | "slides" | "source" | "none">) => ({
    id, title: both(...title), description: both(...description), prompt: both(...prompt), appliesTo,
  });
  return [
    make("plain-language", ["Plain language", "Langage clair"], ["Short words and short sentences, for everyone", "Des mots simples et des phrases courtes, pour tout le monde"], {}, {
      commands: [
        command("simplify", ["Make it simple", "Simplifier"], ["Rewrites for a reader in a hurry", "Récrit pour une personne pressée"], ["Rewrite in plain language. {{input}}", "Récris en langage clair. {{input}}"], ["text", "email"]),
        command("check", ["Find what is hard to read", "Trouver ce qui est difficile à lire"], ["Lists the sentences to change", "Donne la liste des phrases à changer"], ["List the sentences that are hard to read. {{input}}", "Donne la liste des phrases difficiles à lire. {{input}}"], ["text", "email", "source"]),
      ],
      guidance: both("Use short sentences.", "Utilise des phrases courtes."),
    }),
    make("minutes", ["Meeting minutes", "Procès-verbal"], ["Turns notes into decisions, tasks and dates", "Transforme des notes en décisions, en tâches et en dates"], {}, {
      commands: [command("minutes", ["Write the minutes", "Rédiger le procès-verbal"], ["From the notes on the left", "À partir des notes à gauche"], ["Write the minutes. {{input}}", "Rédige le procès-verbal. {{input}}"], ["text", "source", "none"])],
      settings: [{ key: "place", label: both("Usual place", "Lieu habituel"), type: "text", default: "" }, { key: "numbered", label: both("Number the decisions", "Numéroter les décisions"), type: "toggle", default: true }],
    }, ),
    make("inclusive-writing", ["Inclusive writing", "Rédaction épicène"], ["Neutral wording, as the Office recommends", "Des formulations neutres, comme le recommande l’Office"], { enabled: false, state: "off" }, {
      commands: [command("neutral", ["Use neutral words", "Employer des mots neutres"], ["Proposes changes one by one", "Propose les changements un à un"], ["Use neutral wording. {{input}}", "Emploie des formulations neutres. {{input}}"], ["text", "email"])],
    }),
    make("library-catalogue", ["Library catalogue", "Catalogue de la bibliothèque"], ["Finds a title and its place on the shelves", "Trouve un titre et sa place sur les rayons"], {
      source: "installed", installedAt: ctx.ago(60 * 24 * 6), settingsValues: { branch: "Claire-Fontaine" },
      tools: [
        { name: "find_title", serverId: "catalogue", description: ctx.t("Finds a book by title or author", "Trouve un livre par titre ou par auteur"), readOnly: true, allowed: true },
        { name: "shelf_of", serverId: "catalogue", description: ctx.t("Gives the shelf of a book", "Donne le rayon d’un livre"), readOnly: true, allowed: true },
        { name: "reserve", serverId: "catalogue", description: ctx.t("Reserves a book for a member", "Réserve un livre pour une personne abonnée"), readOnly: false, allowed: false },
      ],
    }, {
      author: "Coopérative Rayon Libre", version: "0.4.2", license: "MIT", mcpServers: { catalogue: { command: "catalogue-server" } },
      settings: [{ key: "branch", label: both("Branch", "Succursale"), type: "text", required: true }, { key: "card", label: both("Staff card number", "Numéro de carte du personnel"), type: "secret" }],
      permissions: { network: ["catalogue.saint-aurele.example"], files: "none", externalActions: [both("Reserve a book", "Réserver un livre")] },
    }),
    make("invoice-reader", ["Invoice reader", "Lecteur de factures"], ["Puts scanned invoices in a sheet", "Met les factures numérisées dans une feuille"], { source: "installed", enabled: false, state: "review", installedAt: ctx.ago(9) }, {
      author: "Atelier Pivoine", version: "1.2.0", license: "Apache-2.0", mcpServers: { invoices: { command: "invoices" } },
      commands: [command("invoices", ["Read the invoices", "Lire les factures"], ["One line for each invoice", "Une ligne pour chaque facture"], ["Put these invoices in a sheet. {{input}}", "Mets ces factures dans une feuille. {{input}}"], ["source", "none"])],
      permissions: { network: [], files: "read", externalActions: [] },
    }),
    make("translation-memory", ["Office vocabulary", "Vocabulaire du bureau"], ["Keeps the same words from one letter to the next", "Garde les mêmes mots d’une lettre à l’autre"], {
      source: "installed", state: "failed", installedAt: ctx.ago(60 * 24 * 12),
      error: both("It stopped while starting. Turn it off and on again, or remove it.", "Il s’est arrêté au démarrage. Désactivez-le et réactivez-le, ou retirez-le."),
    }, { author: "Marie-Ève Lavoie", version: "0.1.3", license: "MIT", mcpServers: { words: { command: "words" } }, permissions: { network: [], files: "read", externalActions: [] } }),
  ];
}

export function devices(ctx: Ctx): Device[] {
  const all = { sessionId: null, docId: null, canEdit: true, canApprove: true };
  return [
    { id: "dev_window", kind: "desktop", name: ctx.t("This computer", "Cet ordinateur"), status: "connected", code: "4821", scope: all, createdAt: ctx.ago(200), lastSeenAt: ctx.ago(0), expiresAt: null },
    { id: "dev_word", kind: "word", name: "Microsoft Word", status: "connected", code: "7306", scope: all, createdAt: ctx.ago(190), lastSeenAt: ctx.ago(1), expiresAt: null },
    { id: "dev_browser", kind: "browser", name: "Safari", status: "offline", code: "1594", scope: all, createdAt: ctx.ago(60 * 30), lastSeenAt: ctx.ago(60 * 5), expiresAt: null },
    { id: "dev_phone", kind: "phone", name: ctx.t("Nadia’s phone", "Téléphone de Nadia"), status: "waiting", code: "2758", scope: { sessionId: "s_letter", docId: "d_letter", canEdit: false, canApprove: false }, createdAt: ctx.ago(1), lastSeenAt: ctx.ago(0), expiresAt: ctx.ago(-59) },
  ];
}

export const grants = (ctx: Ctx): FileGrant[] => [
  { id: "gr_1", path: FOLDER, kind: "directory", grantedAt: ctx.ago(60 * 24 * 9), readOnly: false },
  { id: "gr_2", path: `/Users/nadia/Downloads/${ctx.t("Works calendar.pdf", "Calendrier des travaux.pdf")}`, kind: "file", grantedAt: ctx.ago(60 * 26), readOnly: true },
];

export function receipt(ctx: Ctx, minutes = 95): EditReceipt {
  return {
    targetPath: `${FOLDER}/Budget T1.xlsx`, backupPath: "/Users/nadia/Library/Application Support/Cocoon/backups/budget-t1.xlsx", revisionId: "rev_4",
    previousSha256: "a3f1".repeat(16), newSha256: "9c07".repeat(16), createdAt: ctx.ago(minutes), summary: ctx.t("Quarter and difference added", "Trimestre et écart ajoutés"), unsupportedWarnings: [],
  };
}

export const history = (ctx: Ctx): HistoryEntry[] => [
  { id: "h_3", at: ctx.ago(4), label: both("Changed by you", "Modifié par vous"), kind: "revision" },
  { id: "h_2", at: ctx.ago(12), label: both("Proposal accepted", "Proposition acceptée"), kind: "revision" },
  { id: "h_1", at: ctx.ago(95), label: both("Saved over the file, the former one is kept", "Enregistré par-dessus le fichier, l’ancien est gardé"), kind: "file", receipt: receipt(ctx) },
];

export function model(ready: boolean): ModelReadinessStatus {
  return {
    ready, recommendedTier: "medium", recommendedVariantId: "medium-q4", activeTier: ready ? "medium" : null, activeVariantId: ready ? "medium-q4" : null,
    activeQuantization: ready ? "Q4" : null, installedModelPresent: ready, runtimePresent: true, canUpgradePrecision: ready, upgradeTargetQuantization: ready ? "Q6" : null,
    canRollback: false, rollbackCount: 0, warningsEn: [], warningsFr: [], storageIsSsd: true, freeDiskGb: 212, totalRamGb: 16, keptBytes: 0,
  };
}

export const word: WordStatus = { wordInstalled: true, addinInstalled: true, certificate: "trusted", connected: true, manifestPath: "/Users/nadia/Library/Containers/com.microsoft.Word/Data/Documents/wef/cocoon.xml", platformSupported: true };

export const updates = (ctx: Ctx): UpdateStatus => ({ currentVersion: "0.2.0", optIn: false, available: null, canRollback: true, previousVersion: "0.1.4", lastCheckedAt: ctx.ago(60 * 24 * 3) });

export const diagnostics: DiagnosticsInfo = {
  appVersion: "0.2.0", tier: "medium", platform: "darwin", arch: "arm64", totalRamGb: 16, cpuCores: 10, runtimeEngine: "llama.cpp", runtimeVersion: "b9000",
  modelFilename: "assistant.gguf", modelLicense: "Apache-2.0", modelLoaded: true, executionMode: "auto_gpu", contextTokens: 16384, offlineMode: true, telemetryEnabled: false, approvedFolderCount: 1,
};

export const examples: Example[] = [
  { id: "ex_letter", shortcut: "word", title: both("Make a letter clearer", "Rendre une lettre plus claire"), prompt: both("Make this letter shorter and clearer.", "Rendez cette lettre plus courte et plus claire.") },
  { id: "ex_budget", shortcut: "excel", title: both("Complete a budget", "Compléter un budget"), prompt: both("Add the totals and tell me what stands out.", "Ajoutez les totaux et dites-moi ce qui ressort.") },
  { id: "ex_slides", shortcut: "powerpoint", title: both("Prepare a presentation", "Préparer une présentation"), prompt: both("Make five slides from this text.", "Faites cinq diapositives à partir de ce texte.") },
  { id: "ex_email", shortcut: "email", title: both("Answer an email", "Répondre à un courriel"), prompt: both("Write a polite reply that says yes.", "Rédigez une réponse polie qui dit oui.") },
  { id: "ex_find", shortcut: "documents", title: both("Find an answer in files", "Trouver une réponse dans des fichiers"), prompt: both("What does this report ask us to do, and by when?", "Que nous demande ce rapport, et pour quand?") },
];

export const host: AppState["host"] = { nativePicker: true, pdf: true, reveal: true };

export const memory = ({ t, ago }: Ctx): MemoryLine[] => [
  { id: "mem1", text: t("The office closes at 4 pm on Fridays", "Le bureau ferme à 16 h le vendredi"), createdAt: ago(30), session: { id: "gone", title: t("Office hours", "Heures du bureau") } },
  { id: "mem2", text: t("Letters to the city are one page at most", "Les lettres à la ville font une page au plus"), createdAt: ago(60 * 24 * 15) },
  { id: "mem3", text: t("The office closes at 5 pm on Fridays", "Le bureau ferme à 17 h le vendredi"), createdAt: ago(60 * 24 * 54), replacedAt: ago(30) },
];
