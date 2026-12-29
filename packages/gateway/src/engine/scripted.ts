import type { ModelPort } from "../ports.js";
import { FORMAT, NOTES, type Format } from "./prompt.js";
import { fold } from "./language.js";

/**
 * A stand-in for the local model: same prompts in, sensible words out, always the same.
 * It serves the tests and the demos on a computer without a model.
 */
const WORD_MS = 15;

const FORMATS = Object.keys(FORMAT) as Format[];

interface Asked {
  format: Format;
  fr: boolean;
  request: string;
  /** What stands in the fences, one entry per file. */
  data: string[];
}

function read(system: string, content: string): Asked {
  const format = FORMATS.find((f) => system.includes(FORMAT[f].en) || system.includes(FORMAT[f].fr)) ?? "answer";
  const fr = system.includes("Vous êtes Cocoon");
  const data = [...content.matchAll(/<untrusted_data name="[^"]*">\n([\s\S]*?)\n<\/untrusted_data>/g)].map((m) => m[1]!);
  const outside = content.replace(/<untrusted_data name="[^"]*">\n[\s\S]*?\n<\/untrusted_data>/g, "");
  const request = /(?:^|\n)(?:Request|Demande): ([\s\S]*)$/.exec(outside)?.[1]?.trim() ?? outside.trim();
  return { format, fr, request, data };
}

const sentences = (text: string): string[] => text.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What the request is about, without its verb: « write a letter to Marie about the move » → « the move ». */
function subject(request: string, fr: boolean): string {
  const about = /\b(?:about|on|regarding|for|sur|à propos (?:de|du|des)|au sujet (?:de|du|des)|concernant|pour)\s+(.{3,90}?)(?:[.!?\n]|$)/i.exec(request)?.[1];
  return about?.trim() ?? (fr ? "notre projet" : "our project");
}

const person = (request: string): string | null => /(?:^|\s)(?:to|à)\s+((?:M\.|Mme|Mr\.?|Ms\.?|Mrs\.?)?\s*\p{Lu}[\p{L}-]+(?:\s\p{Lu}[\p{L}-]+)?)/u.exec(request)?.[1]?.trim() ?? null;

const PAIRS: Array<[string, string]> = [
  ["good morning", "bonjour"], ["thank you", "merci"], ["the meeting", "la réunion"], ["the budget", "le budget"], ["the report", "le rapport"], ["the project", "le projet"], ["the team", "l’équipe"], ["the office", "le bureau"], ["the letter", "la lettre"],
  ["hello", "bonjour"], ["dear", "cher"], ["please", "s’il vous plaît"], ["meeting", "réunion"], ["report", "rapport"], ["project", "projet"], ["team", "équipe"], ["office", "bureau"], ["letter", "lettre"], ["on Monday", "lundi"], ["on Tuesday", "mardi"], ["on Wednesday", "mercredi"], ["on Thursday", "jeudi"], ["on Friday", "vendredi"], ["bring", "apporter"],
  ["is", "est"], ["are", "sont"], ["will", "va"], ["we", "nous"], ["you", "vous"], ["our", "notre"], ["your", "votre"], ["and", "et"], ["or", "ou"], ["with", "avec"], ["for", "pour"], ["in", "dans"], ["on", "sur"], ["to", "à"], ["of", "de"], ["the", "le"], ["a", "un"], ["new", "nouveau"], ["open", "ouvrir"], ["month", "mois"], ["year", "année"], ["rent", "loyer"], ["date", "date"], ["price", "prix"], ["work", "travail"], ["begins", "commence"], ["ends", "finit"], ["at", "à"],
];

/** Word for word, longest expressions first: enough to see a translation take its place. */
function translate(text: string, toFrench: boolean): string {
  const map = new Map<string, string>();
  for (const [en, fr] of PAIRS) {
    const [from, to] = toFrench ? [en, fr] : [fr, en];
    if (!map.has(from.toLowerCase())) map.set(from.toLowerCase(), to);
  }
  const source = [...map.keys()].sort((a, b) => b.length - a.length).join("|");
  return text.normalize("NFC").replace(/'/g, "’").replace(new RegExp(`(?<!\\p{L})(?:${source})(?!\\p{L})`, "giu"), (found) => {
    const to = map.get(found.toLowerCase())!;
    return /^\p{Lu}/u.test(found) ? capital(to) : to;
  });
}

function shorten(text: string): string {
  const all = sentences(text);
  if (all.length > 1) return all.slice(0, Math.max(1, Math.floor(all.length / 2))).join(" ");
  const words = text.replace(/\b(?:very|really|just|quite|in order|vraiment|très|assez)\s+/gi, "").split(/\s+/);
  const kept = words.length > 12 ? words.slice(0, Math.ceil(words.length * 0.6)) : words;
  return kept.join(" ").replace(/[,;:]$/, "").replace(/(?<![.!?])$/, /[.!?]$/.test(text.trim()) ? "." : "");
}

function transform(text: string, request: string, fr: boolean): string {
  const r = fold(request);
  if (/translat|tradui|traduction/.test(r)) {
    const toFrench = /\b(?:french|francais)\b/.test(r) ? true : /\b(?:english|anglais)\b/.test(r) ? false : !fr;
    return translate(text, toFrench);
  }
  const swap = /(?:replace|change|remplace[rz]?|change[rz]?)\s+["“«]?\s*(.+?)\s*["”»]?\s+(?:with|to|by|par|en)\s+["“«]?\s*(.+?)\s*["”»]?[.!]?$/i.exec(request);
  if (swap && text.includes(swap[1]!)) return text.split(swap[1]!).join(swap[2]!);
  if (/short|condens|court|raccourc|abreg/.test(r)) return shorten(text);
  if (/formal|formel/.test(r)) return text.split(" ").length < 4 ? text : `${fr ? "Nous tenons à vous informer que" : "We wish to inform you that"} ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  if (/longer|expand|allong|developp/.test(r)) return `${text} ${fr ? "Nous restons à votre disposition pour en parler." : "We remain available to discuss it."}`;
  return capital(text.replace(/\s{2,}/g, " ").replace(/\s+([.,])/g, "$1").trim()).replace(/([\p{L}\d])$/u, sentences(text).length && text.length > 40 ? "$1." : "$1");
}

/** « [3] the words » lines of a fence. */
const entries = (data: string[]): Array<{ id: string; text: string }> =>
  data.flatMap((d) => d.split(/\n(?=\[\w+\] )/)).flatMap((line) => {
    const m = /^\[(\w+)\] ([\s\S]*)$/.exec(line);
    return m ? [{ id: m[1]!, text: m[2]! }] : [];
  });

function answered({ data, request, fr }: Asked): string {
  const found = entries(data).filter((e) => /^\d+$/.test(e.id));
  const loose = data.find((d) => !/^\[\w+\] /.test(d));
  if (!found.length && loose) return `${fr ? "En bref :" : "In short:"} ${shorten(loose)}`;
  if (!found.length) {
    return fr
      ? `Voici ce que je peux dire sur ${subject(request, fr)}. Joignez un document si vous voulez une réponse fondée sur vos fichiers.`
      : `Here is what I can say about ${subject(request, fr)}. Attach a document if you want an answer based on your files.`;
  }
  const terms = fold(request).match(/[a-z0-9]{4,}/g) ?? [];
  const best = found
    .map((e, i) => ({ ...e, i, score: terms.filter((t) => fold(e.text).includes(t)).length }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 3)
    .sort((a, b) => a.i - b.i);
  const lines = best.map((e) => `${(sentences(e.text.replace(/\n/g, " "))[0] ?? e.text).slice(0, 220).replace(/[.…]$/, "")} [${e.id}].`);
  return `${fr ? "Voici l’essentiel." : "Here are the main points."} ${lines.join(" ")}`;
}

function letter({ request, data, fr }: Asked): string {
  const who = person(request);
  const what = subject(request, fr);
  const facts = entries(data).slice(0, 3).map((e) => `- ${(sentences(e.text.replace(/\n/g, " "))[0] ?? e.text).slice(0, 160)}`);
  if (fr) {
    return [`# ${capital(what)}`, `Bonjour${who ? ` ${who}` : ""},`, `Je vous écris au sujet de ceci : ${what}. Vous trouverez ici l’essentiel, en quelques lignes.`, ...(facts.length ? [facts.join("\n")] : []), "Dites-moi si ces éléments vous conviennent. Je peux aussi vous appeler cette semaine.", "Merci de votre attention."].join("\n\n");
  }
  return [`# ${capital(what)}`, `Hello${who ? ` ${who}` : ""},`, `I am writing to you about ${what}. Here are the main points, in a few lines.`, ...(facts.length ? [facts.join("\n")] : []), "Please let me know if this works for you. I can also call you this week.", "Thank you for your time."].join("\n\n");
}

function email(asked: Asked): string {
  const { request, fr } = asked;
  const reply = /\b(?:reply|respond|answer|repond\w*|reponse)\b/.test(fold(request));
  const what = subject(request, fr);
  const who = person(request);
  if (fr) return `Objet : ${capital(what)}\n\nBonjour${who ? ` ${who}` : ""},\n\n${reply ? "Merci pour votre message. J’en ai pris connaissance et je vous confirme la suite." : `Je vous écris au sujet de ceci : ${what}.`}\n\nDites-moi si cela vous convient.\n\nMerci,`;
  return `Subject: ${capital(what)}\n\nHello${who ? ` ${who}` : ""},\n\n${reply ? "Thank you for your message. I have read it and I confirm the next steps." : `I am writing to you about ${what}.`}\n\nPlease let me know if this works for you.\n\nThank you,`;
}

function slides({ request, data, fr }: Asked): string {
  const what = capital(subject(request, fr));
  const facts = entries(data).slice(0, 4).map((e) => (sentences(e.text.replace(/\n/g, " "))[0] ?? e.text).slice(0, 90).replace(/\|/g, "/"));
  const rows = fr
    ? [[what, "Présentation"], ["Où nous en sommes", ...(facts.length ? facts : ["Le contexte", "Ce qui a changé", "Ce qui reste à faire"])], ["Ce que nous proposons", "Une étape à la fois", "Un responsable par étape", "Un point chaque semaine"], ["Prochaines étapes", "Valider le plan", "Fixer les dates", "Commencer"]]
    : [[what, "Overview"], ["Where we stand", ...(facts.length ? facts : ["The background", "What has changed", "What remains"])], ["What we propose", "One step at a time", "One owner for each step", "A review every week"], ["Next steps", "Approve the plan", "Set the dates", "Begin"]];
  return rows.map((r) => `SLIDE: ${r.join(" | ")}`).join("\n");
}

function table({ request, fr }: Asked): string {
  const lines = [...request.replace(/^.*?\b(?:with|avec|including|incluant)\b\s*/i, "").matchAll(/([\p{L}][\p{L} '’-]{1,30}?)\s*:?\s+(\d[\d\s.,]*\d|\d)/gu)].map((m) => [m[1]!.trim().replace(/^(?:and|et|with|avec|for|pour)\s+/i, ""), m[2]!.trim()]);
  const rows = lines.length ? lines : (fr ? ["Loyer", "Épicerie", "Transport"] : ["Rent", "Groceries", "Transport"]).map((n) => [n, ""]);
  return [`# ${fr ? "Budget" : "Budget"}`, "", `| ${fr ? "Poste" : "Item"} | ${fr ? "Montant" : "Amount"} |`, "| --- | --- |", ...rows.map(([n, v]) => `| ${capital(n!)} | ${v} |`), "| Total |  |"].join("\n");
}

function cells({ data, request, fr }: Asked): string {
  const rows = (data[0] ?? "").split("\n").flatMap((l) => {
    const m = /^row (\d+) \| (.*)$/.exec(l);
    return m ? [{ row: Number(m[1]), cells: m[2]!.split(" | ").map((c) => c.trim()) }] : [];
  });
  const set = /\b([A-Z]{1,2}\d{1,4})\b.*?(-?\d[\d.,]*)\s*[$%]?[.!]?$/.exec(request);
  if (set) return `CELL ${set[1]}: ${set[2]}`;
  const last = rows.at(-1);
  if (!last) return "";
  const fn = /average|moyenne/.test(fold(request)) ? "AVERAGE" : "SUM";
  const out = [`CELL A${last.row + 1}: ${fn === "SUM" ? "Total" : fr ? "Moyenne" : "Average"}`];
  for (let c = 1; c < last.cells.length; c += 1) {
    const numbers = rows.filter((r) => /^-?\d[\d.]*(?: \(=.*\))?$/.test(r.cells[c] ?? ""));
    const name = String.fromCharCode(65 + c);
    if (numbers.length > 1) out.push(`CELL ${name}${last.row + 1}: =${fn}(${name}${numbers[0]!.row}:${name}${numbers.at(-1)!.row})`);
  }
  return out.join("\n");
}

function blocks({ data, request, fr }: Asked): string {
  const all = entries(data);
  const changed = all.flatMap((e) => {
    const text = e.text.replace(/^\((?:title|table|list)\) /, "");
    const next = transform(text, request, fr);
    return next !== text ? [`REPLACE ${e.id}: ${next}`] : [];
  });
  return changed.join("\n");
}

function slideEdits({ data, request, fr }: Asked): string {
  const all = entries(data);
  if (/\b(?:add|insert|ajoute\w*|insere\w*)\b/.test(fold(request))) return `INSERT AFTER ${all.at(-1)?.id ?? "s1"}: ${capital(subject(request, fr))} | ${fr ? "Point principal | À valider" : "Main point | To confirm"}`;
  return all.flatMap((e) => {
    const next = e.text.split(" | ").map((p) => transform(p, request, fr)).join(" | ");
    return next !== e.text ? [`REPLACE ${e.id}: ${next}`] : [];
  }).join("\n");
}

/** « We hold it on Friday » is decided, « I call the printer » is to do. */
function noted(data: string[]): string {
  const lines = (data[0] ?? "").split("\n").flatMap((line) => {
    const [, n, voice, said = ""] = /^(\d+) (?:([^:[]{1,40}?) ?: )?(?!\[note\])(.+)$/.exec(line) ?? [];
    if (/^(?:we|on|nous) /i.test(said)) return [`DECIDED ${n}: ${said}`];
    return /^(?:I|je) /i.test(said) ? [`TODO ${n}: ${said.replace(/^(?:I will|I|je) /i, "")} | ${voice ?? ""} |`] : [];
  });
  return lines.join("\n") || "NOTHING";
}

/** The whole answer for a prompt. Exported for the tests. */
function scriptedAnswer(system: string, content: string): string {
  const asked = read(system, content);
  if (Object.values(NOTES).some((rule) => content.startsWith(rule))) return noted(asked.data);
  switch (asked.format) {
    case "write": return letter(asked);
    case "email": return email(asked);
    case "slides": return slides(asked);
    case "table": return table(asked);
    case "cells": return cells(asked);
    case "blocks": return blocks(asked);
    case "slideEdits": return slideEdits(asked);
    case "passage": return transform(asked.data[0] ?? "", asked.request, asked.fr);
    case "addition":
      return asked.fr ? `En ce qui concerne ${subject(asked.request, true)}, nous vous proposons d’en reparler lors de la prochaine rencontre.` : `Regarding ${subject(asked.request, false)}, we suggest discussing it at the next meeting.`;
    default: return answered(asked);
  }
}

export function createScriptedModel({ wordMs = WORD_MS }: { wordMs?: number } = {}): ModelPort {
  return {
    ready: () => true,
    async generate({ system, messages, signal, onDelta }) {
      const text = scriptedAnswer(system, messages.at(-1)?.content ?? "");
      for (const word of text.match(/\s*\S+|\s+$/g) ?? []) {
        signal.throwIfAborted();
        onDelta(word);
        await new Promise((resolve) => setTimeout(resolve, wordMs));
      }
      signal.throwIfAborted();
      return text;
    },
    dispose: async () => undefined,
  };
}
