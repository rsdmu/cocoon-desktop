import type { Fact, FactKind } from "../types.js";
import { fold, sentences } from "./text.js";

/** Names and what a sentence does, found by habit: these warn, they never block. */

const HABIT: Array<[FactKind, RegExp]> = [
  ["decision", /\b(?:decided|agreed|approved|resolved|decision|a ete (?:decide|convenu|adopte|approuve)|(?:avons|ont|a) (?:decide|convenu|approuve|adopte|accepte|choisi))\b/],
  ["owner", /\b(?:is responsible for|will (?:take care|handle|lead|send|prepare|call|check|confirm|update|book|write)|(?:s'occupe|s'occupera|est responsable|se charge|se chargera|enverra|preparera|appellera|verifiera|confirmera|redigera|reservera))\b/],
  ["request", /\b(?:please|could you|can you|would you|need you to|let me know|veuillez|merci de|pouvez-vous|pourriez-vous|peux-tu|pourrais-tu|s'il vous plait|svp|priere de)\b/],
];
const DUE = /\b(?:by|before|due|deadline|no later than|until|d'ici|avant|au plus tard|echeance|date limite|jusqu'au)\b/;
const OPENERS = new Set("the a an this that these those it we you they he she i if when please hello hi dear thanks thank yes no our your my all for in on at to from as and but or bonjour merci le la les un une des ce cette ces il elle nous vous ils elles je tu si quand oui non notre votre nos vos mon ma mes pour dans sur de du au aux et mais ou l d c veuillez madame monsieur subject objet re ask call email contact send demandez appelez envoyez contactez".split(" "));
const CAPITALS = /(?<![\p{L}\d@.])\p{Lu}[\p{L}'’-]+(?:[ \u00a0](?:(?:de|du|des|la|le|of|d['’])[ \u00a0]?)?\p{Lu}[\p{L}'’-]+)*/gu;

type Loose = Omit<Fact, "id">;

function names(text: string, from: Fact["from"], free: (start: number, end: number) => boolean): Loose[] {
  const out: Loose[] = [];
  let at = 0;
  for (const sentence of sentences(text)) {
    const base = text.indexOf(sentence, at);
    at = base + sentence.length;
    for (const m of sentence.matchAll(CAPITALS)) {
      let raw = m[0];
      let start = m.index;
      const first = raw.split(/[ \u00a0'’]/)[0]!;
      if (OPENERS.has(fold(first))) {
        raw = raw.slice(first.length + 1);
        start += first.length + 1;
      }
      const opens = /^[\s"“«(*#>•–-]*$/.test(sentence.slice(0, start));
      if (raw.length < 3 || !/^\p{Lu}/u.test(raw) || (opens && !/[ \u00a0]/.test(raw)) || !free(base + start, base + start + raw.length)) continue;
      out.push({ kind: "name", raw, key: `name:${fold(raw).replace(/\u00a0/g, " ")}`, from, sentence, certain: false, span: { start: base + start, end: base + start + raw.length } });
    }
  }
  return out;
}

const short = (sentence: string): string => fold(sentence).replace(/[^a-z0-9 ]/g, "").slice(0, 80);

export function statements(text: string, firm: Loose[], from: Fact["from"], free: (start: number, end: number) => boolean): Loose[] {
  const out = names(text, from, free);
  let at = 0;
  for (const sentence of sentences(text)) {
    const start = text.indexOf(sentence, at);
    at = start + sentence.length;
    const base = { raw: sentence, from, sentence, certain: false, span: { start, end: at } };
    const plain = fold(sentence);
    if (/\?["”’»)\s]*$/.test(sentence)) out.push({ ...base, kind: "question", key: `question:${short(sentence)}` });
    for (const [kind, re] of HABIT) if (re.test(plain)) out.push({ ...base, kind, key: `${kind}:${short(sentence)}` });
    const when = DUE.test(plain) && firm.find((f) => (f.kind === "date" || f.kind === "time") && f.span!.start >= start && f.span!.end <= at);
    if (when) out.push({ ...base, kind: "deadline", key: `deadline:${when.key}` });
  }
  return out;
}
