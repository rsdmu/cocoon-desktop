// What the model is sent, word for word, for a fixed set of requests: the whole app is real, up to the server, and only
// the server is a stand-in. No model is loaded.
//   node tests/gateway/_prompts.mjs show [family]   every request sent, to compare two commits with diff
//   node tests/gateway/_prompts.mjs write           writes prompts-frozen.json again, once the change is wanted
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.TZ = "America/Toronto";
/** The date is in the prompts: it starts from the same moment each time, and time goes on. */
const RealDate = Date;
const shift = RealDate.UTC(2026, 11, 15, 17) - RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + shift]));
  }
  static now() {
    return RealDate.now() + shift;
  }
};

const { load } = await import("./_dist.mjs");
const { budget, letter, mail, p, recalling, setup } = await import("./_box.mjs");
const { LlamaServerRuntime } = await import("../../packages/inference/dist/index.js");
const { createLocalModel } = await load("services/localModel.js");

/** Writes down how it was started and each request. It answers with the last text it was shown, or the first choice it has. */
const SERVER = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
const model = value("-m");
fs.writeFileSync(model + ".args", JSON.stringify(args));
setTimeout(() => process.exit(), 300_000).unref();
const answer = ({ messages, grammar, logprobs }) => {
  const asked = messages.at(-1).content;
  // Max is held to the words that open its answer, and these are no choice.
  const first = /^(?:root ::= " to".*\\nanswer|root) ::= "(?! to")([^"]+)"/m.exec(grammar ?? "")?.[1];
  if (first) return first;
  const shown = [...asked.matchAll(/(?:<untrusted_data[^>]*>|<<<)\\n([^]*?)\\n(?:<\\/untrusted_data>|>>>)/g)].at(-1)?.[1];
  return shown ?? "Subject: The visit\\n\\nHello,\\n\\nThe visit is on Friday.\\n\\nThank you.";
};
require("node:http").createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  if (!req.url.endsWith("/chat/completions")) return res.writeHead(200).end(JSON.stringify(req.url === "/tokenize" ? { tokens: Array(Math.ceil(body.length / 4)).fill(0) } : { model_path: model }));
  fs.appendFileSync(model + ".sent", body + "\\n");
  const words = answer(JSON.parse(body));
  const probs = JSON.parse(body).logprobs ? { logprobs: { content: [{ token: words, logprob: -0.1, top_logprobs: [{ token: words, logprob: -0.1 }] }] } } : {};
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.write("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: words }, ...probs }] }) + "\\n\\n");
  res.end("data: " + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n");
}).listen(Number(value("--port")), value("--host"));
`;

export const FAMILIES = {
  medium: { file: "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf", adapterId: "inkling-2-mini" },
  large: { file: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_XXS.gguf", adapterId: "muse-glimmer-1.5" },
};

const file = (name) => ({ attachments: [{ kind: "file", path: `/ok/${name}`, name }] });
const TEXTS = {
  "/ok/garden.txt": "Community garden, rules for 2027.\n\nThe garden opens on 1 May and closes on 15 October. A plot costs $45 for the season.\n\nWater is free until 9 a.m. After that, the taps are closed.\n\nDogs stay outside the fence. Compost goes in the green bins.\n\nQuestions: Nadia Roy, 514 555-0142.",
  "/ok/piscine.txt": "Avis de la piscine du quartier.\n\nLa piscine sera fermée du 4 au 18 janvier pour changer la pompe. Les cours du mardi sont déplacés au jeudi, à la même heure.\n\nLes abonnements sont prolongés de deux semaines. Il n’y a rien à faire.\n\nPour un remboursement, écrivez avant le 31 janvier à l’accueil.",
  // The stand-in gives back what it was shown: lines that do not work bring the second try.
  "/ok/costs.txt": "Costs of the fair.\n| Item | Cost |\n|---|---|\n| Tent | =NOPE(3) |\n| Lamp | =3*4 |",
  "/ok/change.txt": "What to change.\nFILL D2:D4: =NOPE(C2)",
};
const LETTRE = { kind: "text", blocks: [p("b1", "Bonjour Madame Côté,"), p("b2", "Je vous écris au sujet du bruit dans la cour. Depuis deux semaines, il commence avant 6 h."), p("b3", "Pourriez-vous en parler au concierge ?"), p("b4", "Merci,"), p("b5", "Paul Gagnon")] };
const AVIS = { kind: "text", blocks: [p("b1", "Avis aux locataires"), p("b2", "Le chauffage sera arrêté le mardi 5 mai, de 8 h à midi, pour une réparation à la chaufferie. Retour de l’eau chaude en début de soirée."), p("b3", "Présence du concierge dans le hall toute la matinée. Merci de la compréhension de tous.")] };
const HOLA = { kind: "text", blocks: [p("b1", "Hola Marta,"), p("b2", "La reunión del viernes es en la sala grande y no en la biblioteca. Trae las fotos, por favor."), p("b3", "Un abrazo, Inés")] };
const LONG = { kind: "text", blocks: Array.from({ length: 14 }, (_, i) => p(`l${i}`, `Part ${i + 1}. The hall is rented by the hour, the key is at the desk, and the floor is swept before leaving. ${"The next group must find the room as it was. ".repeat(4)}`)) };
/** An English sheet: its names alone have accents. */
const SHIFTS = { kind: "sheet", sheets: [{ id: "sh1", name: "Shifts", charts: [], rows: [["Employee", "Place", "Hours", "Rate"], ["Renée Caron", "Café Léo", 7.5, 18.5], ["Zoé Hébert", "École Roy", 6, 19]].map((row) => row.map((value) => ({ value }))) }] };
const DECK = { kind: "slides", slides: [{ id: "s1", layout: "title", title: "The library", bullets: [], notes: "" }, { id: "s2", layout: "content", title: "Hours", bullets: ["Open on Monday", "Closed on Sunday"], notes: "" }, { id: "s3", layout: "content", title: "Cards", bullets: ["A card is free"], notes: "" }] };

/** A meeting that was recorded, for « Write the notes »: three voices, one without a name, and a line that was typed. */
const meeting = (names, typed, ...said) => ({ recording: { id: "r_1", title: "", state: "ready", speakers: 3, names, typed: [{ at: 9, text: typed }] }, lines: said.map(([speaker, text], i) => ({ from: i * 5, to: i * 5 + 5, speaker, text })) });
const CLUB = meeting({ 1: "Ada", 2: "Bo" }, "find the keys", [1, "The rink is free on Sunday evenings."], [2, "So we skate on Sunday at seven, all right?"], [1, "Yes, Sunday."], [3, "I call the city before Thursday."]);
const CHORALE = meeting({ 1: "Léa", 2: "Hugo" }, "trouver les clés", [1, "La salle est libre le mardi soir."], [2, "Alors on répète le mardi à sept heures ?"], [1, "Oui, le mardi."], [3, "J’appelle la ville avant jeudi."]);

const KEPT = ["I work on Tuesdays and Thursdays", "My dog is called Biscuit", "Keep my emails short"];
const GARDES = ["Je travaille le mardi et le jeudi", "Mon chien s’appelle Biscuit", "Garde mes courriels courts"];

/** Name, requests in a row, what is open, the settings, and what the person asked to remember. Written for this list: none is a case of a measure. */
const TALKS = [
  ["ask-en", ["Why do leaves turn red in autumn?"]],
  ["ask-fr", ["Pourquoi la neige est-elle blanche ?"]],
  ["ask-then-shorter-en", ["Give me three ideas for a rainy Sunday with children", "Make it shorter"]],
  ["ask-then-other-language", ["What should I bring to a potluck?", "Now in French"]],
  ["ask-then-spanish", ["What should I bring to a potluck?", "Now in Spanish"]],
  ["say-in-other-language", ["How do I say good luck in Portuguese?"]],
  ["docqa-en", [["When does the garden open, and what does a plot cost?", file("garden.txt")]]],
  ["docqa-fr", [["Quand la piscine est-elle fermée ?", file("piscine.txt")]]],
  ["docqa-not-there", [["Is there a place to park?", file("garden.txt")]]],
  ["docqa-then-more", [["When does the garden open?", file("garden.txt")], "and when does it close?", "How do I boil an egg?"]],
  ["docqa-fr-then-other", [["Quand la piscine est-elle fermée ?", file("piscine.txt")], "Comment enlever une tache de vin ?"]],
  ["summary-en", [["Sum this up in three points", file("garden.txt")]]],
  ["summary-fr", [["Résume cet avis en deux phrases", file("piscine.txt")]]],
  ["summary-across", [["Résume ce document en français", file("garden.txt")]]],
  ["email-en", ["Write an email to my landlord: the kitchen tap has been leaking since Tuesday"]],
  ["email-fr", ["Écris un courriel à l’école : Léa sera absente jeudi, elle a un rendez-vous"]],
  ["email-friend-fr", ["Écris un courriel à mon amie Sophie pour l’inviter à souper samedi"]],
  ["email-to-french", ["Write an email in French to my sister: the train arrives at 5 p.m."]],
  ["email-spanish", ["Write an email to Luis in Spanish: the class starts at nine"]],
  ["email-from-file", [["Write an email to the members about these dates", file("garden.txt")]]],
  ["reply", ["Reply to say that Friday works for me"], mail()],
  ["letter-en", ["Write a letter to the city asking for a crosswalk near the park"]],
  ["letter-fr", ["Rédige une lettre à la ville pour demander un passage piéton près du parc"]],
  ["letter-friend-fr", ["Écris une lettre à ma grand-mère pour la remercier du foulard"]],
  // What Cocoon says of its own work comes back as what was said before.
  ["letter-fr-then-changed", ["Rédige une lettre à la voisine pour lui proposer de partager le jardin", "Raccourcis-la", "Ajoute une phrase sur les outils"]],
  ["email-fr-then-changed", ["Écris un courriel à Marc : la répétition est remise au 14", "Rends-le plus chaleureux", "Trouve un objet plus clair"]],
  ["letter-en-then-changed", ["Write a letter to the neighbour offering to share the garden", "Make it shorter", "Add a sentence about the tools"]],
  ["report-en", [["Write a one-page note on the garden for new members", file("garden.txt")]]],
  ["report-fr", [["Rédige une note d’une page sur la fermeture", file("piscine.txt")]]],
  ["translate-doc", ["Translate this letter into English"], LETTRE],
  ["translate-doc-fr", ["Traduis ce texte en français"], letter],
  ["translate-doc-spanish", ["Translate this into Spanish"], letter],
  ["translate-pasted", ["Translate “The bus stops here after six, but not on Sundays.” into French"]],
  ["notice-shorter-fr", ["Raccourcis cet avis"], AVIS],
  ["notice-warmer-en", ["Make this notice friendlier"], AVIS],
  ["notice-translate", ["Traduis cet avis"], AVIS],
  ["notice-to-spanish", ["Traduis cet avis en espagnol"], AVIS],
  ["notice-ask", ["Who is the caretaker?"], AVIS],
  ["spanish-shorter", ["Make it shorter"], HOLA],
  ["spanish-translate-fr", ["Traduis cette lettre"], HOLA],
  ["spanish-to-italian", ["Translate this letter into Italian"], HOLA],
  ["shorter-en", ["Make it shorter"], letter],
  ["shorter-fr", ["Raccourcis cette lettre"], LETTRE],
  ["order-in-the-other-language", ["Make this letter warmer"], LETTRE],
  ["correct-fr", ["Corrige les fautes"], LETTRE],
  ["simplify-en", ["Use simpler words"], letter],
  ["add-line-en", ["Add a sentence about parking behind the hall"], letter],
  ["add-line-fr", ["Ajoute une phrase sur le stationnement"], LETTRE],
  ["replace-point", ["Change the day of the meeting to Tuesday and say why it matters"], letter],
  ["replace-point-fr", ["Change la date pour mardi et explique pourquoi"], LETTRE],
  ["long-text-one-point", ["In part 7, say that the key is now with the caretaker"], LONG],
  ["long-text-shorter", ["Make it shorter"], LONG],
  ["selection", [["Make this friendlier", { selection: { text: "The office is open.", blockIds: ["b_two"] } }]], letter],
  ["email-subject", ["Find a better subject"], mail()],
  ["email-title-fr", ["Trouve un objet plus clair"], { kind: "email", email: { to: [], cc: [], subject: "Info", blocks: LETTRE.blocks } }],
  ["email-changed", ["Say that I will bring the cake"], mail()],
  ["sheet-new-en", ["Make a table for a camping weekend: tent 80, food 120, gas 45"]],
  ["sheet-new-fr", ["Fais un tableau des dépenses : loyer 900, épicerie 420, autobus 97"]],
  ["sheet-edit-en", ["Add a column with the difference between 2026 and 2025"], budget],
  ["sheet-edit-fr", ["Trie les lignes du plus cher au moins cher"], budget],
  ["sheet-edit-names", ["Add a column with the pay of each person"], SHIFTS],
  ["sheet-new-second-try", [["Make a spreadsheet of these costs", file("costs.txt")]]],
  ["sheet-edit-second-try-fr", [["Ajoute une colonne au tableau avec ce fichier", file("change.txt")]], budget],
  ["sheet-colour-fr", ["Surligne ce qui coûte plus de 500 en 2026"], budget],
  ["answer-to-a-letter", ["Write my answer to this letter"], letter],
  ["slides-en", ["Make 5 slides about the library for new families"]],
  ["slides-fr", ["Fais une présentation sur le recyclage à l’école"]],
  ["slides-from-file", [["Make slides from this, with what to say", file("garden.txt")]]],
  ["slides-edit", ["Add a slide on late fees"], DECK],
  ["slides-to-french", ["Put the slides in French"], DECK],
  ["tone-warm", ["Write an email to the team: the potluck is on the 20th"], null, { tone: "warm" }],
  ["tone-formal-fr", ["Écris un courriel au directeur pour demander un congé le 12"], null, { tone: "formal" }],
  ["tone-plain-fr", [["Explique cet avis", file("piscine.txt")]], null, { tone: "plain" }],
  ["app-in-french-ask", ["Pourquoi le ciel est-il bleu ?"], null, { locale: "fr" }],
  ["app-in-french-ask-en", ["Why is the sky blue?"], null, { locale: "fr" }],
  ["app-in-french-docqa", [["Combien coûte une parcelle ?", file("garden.txt")]], null, { locale: "fr" }],
  ["app-in-french-email", ["Écris un courriel à Luc : la clé est chez le voisin"], null, { locale: "fr" }],
  ["app-in-french-letter-en", ["Shorten this"], letter, { locale: "fr" }],
  ["app-in-french-letter", ["Rends la lettre plus douce"], LETTRE, { locale: "fr" }],
  ["app-in-french-sheet", ["Ajoute une ligne de total"], budget, { locale: "fr" }],
  ["app-in-french-slides", ["Fais 4 diapos sur la bibliothèque"], null, { locale: "fr" }],
  ["terms", ["Write an email to our clients about the new hours"], null, { terminology: [{ use: "members", insteadOf: "clients" }], letterhead: { name: "Rivière Arts Centre", signature: "Ana Roy" } }],
  ["memory-ask-en", ["What day is best for a walk in the park?"], null, {}, KEPT],
  ["memory-ask-fr", ["Quel jour choisir pour une promenade au parc ?"], null, {}, GARDES],
  ["memory-docqa-en", [["When does the garden open?", file("garden.txt")]], null, {}, KEPT],
  ["memory-email-en", ["Write an email to the team: the potluck is on the 20th"], null, {}, KEPT],
  ["memory-email-fr", ["Écris un courriel à l’école : Léa sera absente jeudi"], null, {}, GARDES],
  ["memory-letter-fr", ["Rédige une lettre à la ville pour demander un passage piéton près du parc"], null, {}, GARDES],
  ["memory-shorter-en", ["Make it shorter"], letter, {}, KEPT],
  ["memory-slides-en", ["Make 5 slides about the library for new families"], null, {}, KEPT],
  // A translation adds nothing, and a sheet is made of its own figures.
  ["memory-translate-doc", ["Translate this letter into English"], LETTRE, {}, GARDES],
  ["memory-sheet-edit", ["Add a column with the difference between 2026 and 2025"], budget, {}, KEPT],
  ["notes-en", [["Write the notes of this meeting", { recordingId: "r_1" }]], null, {}, null, CLUB],
  // Neither the tone nor the memory: what was said is the only source.
  ["notes-fr", [["Écris les notes de cette réunion", { recordingId: "r_1" }]], null, { tone: "warm" }, GARDES, CHORALE],
];

/** Every request to the server, in order, for each conversation of the list. */
export async function render(family, { tuned = false, locale = "en" } = {}) {
  const { file: name, adapterId } = FAMILIES[family];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `cocoon-prompts-${family}-`));
  const at = (one) => path.join(dir, one);
  fs.writeFileSync(at("llama-server"), SERVER, { mode: 0o755 });
  fs.writeFileSync(at(name), "model");
  fs.writeFileSync(at("tuned.gguf"), "GGUF");
  const runtime = new LlamaServerRuntime();
  const stop = new AbortController();
  try {
    await runtime.start({
      binaryPath: at("llama-server"), modelPath: at(name), adapterId, stateDir: dir, skipHardwareHostProbes: true, startupTimeoutMs: 30_000, env: { PATH: process.env.PATH },
      hardwareOverrides: { totalRamGb: 64, cpuCores: 8, gpu: { available: false, backend: "none", name: "", unifiedMemory: false, vramGb: 0 }, storage: { freeDiskGb: 500 } },
      ...(tuned ? { tuningPath: at("tuned.gguf") } : {}),
    });
    const session = { runtime, maxOutputTokens: 2048, signal: stop.signal, release: () => undefined };
    const bridge = { paths: { modelsDir: dir, dataDir: dir }, cancel: () => undefined, clearCancellation: () => undefined, acquireWarmLlamaSession: async () => session, dispose: async () => undefined };
    const model = createLocalModel({ bridge });
    const sent = [];
    for (const [title, requests, open, values, told, held] of TALKS) {
      fs.writeFileSync(at(`${name}.sent`), "");
      const box = setup({ model, texts: TEXTS, guidance: [], values: { locale, ...values }, ...(told ? { memory: recalling(() => told) } : {}), ...(held ? { recordings: { get: () => ({ ...held.recording, sessionId: box.session.id }), lines: (_id, from) => ({ lines: held.lines.slice(from) }) } } : {}) });
      const doc = open && box.start(structuredClone(open));
      for (const one of requests) {
        const [text, more] = Array.isArray(one) ? one : [one];
        await box.ask(text, more?.selection ? { selection: { ...more.selection, docId: doc.id } } : more);
      }
      const bodies = fs.readFileSync(at(`${name}.sent`), "utf8").split("\n").filter(Boolean).map((line) => ({ ...JSON.parse(line), model: undefined }));
      sent.push([title, bodies]);
    }
    const args = JSON.parse(fs.readFileSync(at(`${name}.args`), "utf8"));
    const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
    return { sent, server: { jinja: args.includes("--jinja"), kv: value("--override-kv"), effort: value("--reasoning-effort") } };
  } finally {
    stop.abort();
    await runtime.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const print = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A print of each conversation, small enough to be kept beside the code. */
export async function prints(family, rendered = render(family)) {
  const { sent, server } = await rendered;
  return { server, talks: Object.fromEntries(sent.map(([title, bodies]) => [title, `${bodies.length} ${print(JSON.stringify(bodies))}`])) };
}

export const FROZEN = path.join(path.dirname(fileURLToPath(import.meta.url)), "prompts-frozen.json");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , what, family] = process.argv;
  if (what === "show") {
    for (const one of family ? [family] : Object.keys(FAMILIES)) {
      const { sent, server } = await render(one);
      console.log(`######## ${one} ${JSON.stringify(server)}`);
      for (const [title, bodies] of sent) for (const [n, { messages, ...rest }] of bodies.entries()) console.log(`==== ${one} ${title} ${n + 1} ${JSON.stringify(rest)}\n${messages.map(({ role, content }) => `-- ${role}\n${content}`).join("\n")}`);
    }
  } else if (what === "write") {
    const all = {};
    for (const one of Object.keys(FAMILIES)) all[one] = await prints(one);
    fs.writeFileSync(FROZEN, `${JSON.stringify(all, null, 2)}\n`);
  } else console.log("show [medium|large], or write");
}
