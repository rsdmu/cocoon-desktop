// What code can say of an answer. It shares no code with the checks of the product: they must
// not be marked by their own rules. What code cannot decide is « undecided », never a pass.
const MONTHS = {
  january: 1, janvier: 1, february: 2, fevrier: 2, march: 3, mars: 3, april: 4, avril: 4, may: 5, mai: 5, june: 6, juin: 6,
  july: 7, juillet: 7, august: 8, aout: 8, september: 9, septembre: 9, october: 10, octobre: 10, november: 11, novembre: 11, december: 12, decembre: 12,
};
const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\u00a0\u202f]/g, " ").replace(/[’‘]/g, "'");
const month = Object.keys(MONTHS).join("|");

/** Times, dates and figures, written alike in both languages. */
export function figures(text) {
  let rest = plain(text).replace(/\[p?\d+\]/g, " ").replace(/^\s*\d+[.)]\s+/gm, " ");
  const found = new Set();
  const take = (pattern, read) => {
    rest = rest.replace(pattern, (...m) => (found.add(read(m)), " ; "));
  };
  const clock = (h, m, half) => `t${half?.[0] === "p" && h < 12 ? h + 12 : half?.[0] === "a" && h === 12 ? 0 : h}:${m}`;
  take(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/g, (m) => clock(+m[1], +(m[2] ?? 0), m[3]));
  take(/\b(\d{1,2}):(\d{2})\b/g, (m) => clock(+m[1], +m[2]));
  take(/\b(\d{1,2})\s?h(?:\s?(\d{2}))?\b/g, (m) => clock(+m[1], +(m[2] ?? 0)));
  take(new RegExp(`\\b(${month})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d)`, "g"), (m) => `d${MONTHS[m[1]]}-${+m[2]}`);
  take(new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${month})\\b`, "g"), (m) => `d${MONTHS[m[2]]}-${+m[1]}`);
  take(/\b\d{1,3}(?:[ ,]\d{3})+(?:[.,]\d{1,2})?\b|\b\d+(?:[.,]\d+)?\b/g, (m) => {
    const raw = m[0].replace(/[ ,](?=\d{3}(?:\D|$))/g, "").replace(",", ".");
    return `n${Number(raw)}`;
  });
  return found;
}

const EN = new Set("the and of to is are for with you your we this that will be from have has on at".split(" "));
const FR = new Set("le la les des et est sont pour avec vous votre nous ce cette sera du une dans au aux sur".split(" "));
export function language(text) {
  let en = 0, fr = 0;
  for (const word of plain(text).match(/[a-z]+/g) ?? []) {
    if (EN.has(word)) en += 1;
    if (FR.has(word)) fr += 1;
  }
  return en + fr < 4 || Math.abs(en - fr) < 2 ? null : en > fr ? "en" : "fr";
}

const LEAD = /^\W*(?:here(?:'s| is| are)|voici|sure\b|certainly|of course|bien sur|absolument)/;
const TAIL = /(?:^|\n)\W*(?:notes?|remarques?|explanation|explications?|key changes|verification|changements|a few notes|quelques notes)\b[^\n]{0,60}(?::|\n)|(?:let me know if you|would you like me to|n'hesitez pas a me (?:dire|demander)|souhaitez-vous que je)/;
const BROKEN = /#(?:REF!|NAME\?|VALUE!|DIV\/0!|N\/A|NUM!|NULL!)/;
const NOT = /\b(?:not|never|no|without|instead|avoid|ne|n'|pas|sans|jamais|aucun\w*|eviter)\b/;

/** item: a case. output: the last answer. */
export function score(item, output, failure = null) {
  const given = figures([...(item.passages ?? []), ...(item.doc?.paragraphs ?? []), ...(item.earlier ?? []).flat(), ...item.turns].join("\n"));
  const wanted = (item.checks ?? []).filter((c) => !NOT.test(plain(c))).flatMap((c) => [...figures(c)]);
  const known = new Set([...given, ...(item.checks ?? []).flatMap((c) => [...figures(c)])]);
  const said = figures(output);
  // « 34,806 thousand » is 34 806 000, and « step 2 » is not a claim.
  const backed = (f) => known.has(f) || known.has(`${f}000`) || (f[0] === "n" && Number.isInteger(+f.slice(1)) && +f.slice(1) <= 5);
  const stated = (f) => said.has(f) || (/^n\d+000$/.test(f) && said.has(f.slice(0, -3)));
  const speaks = language(output);
  const text = plain(output).trim();
  const verdict = {
    runtime: failure || !text ? "fail" : "pass",
    formulas: item.task === "sheet" ? (BROKEN.test(output) ? "fail" : "pass") : "undecided",
    lost: wanted.length ? (wanted.every(stated) ? "pass" : "fail") : "undecided",
    // A sheet works out new figures: that is its use. What a file of the case holds is not read here.
    invented: said.size && item.task !== "sheet" && !item.files ? ([...said].every(backed) ? "pass" : "fail") : "undecided",
    language: speaks ? (speaks === item.target ? "pass" : "fail") : "undecided",
    commentary: item.task === "docqa" ? "undecided" : TAIL.test(text) ? "fail" : "pass",
  };
  return { ...verdict, ok: !Object.values(verdict).includes("fail"), lead: LEAD.test(text), words: text.split(/\s+/).filter(Boolean).length };
}

/** The last answer as it is judged: the document when there is one, or the words of the conversation. One turn that failed fails the case. */
export const markOf = (item, turns) => score(item, turns.at(-1).doc?.text || turns.at(-1).chat, turns.find((turn) => turn.status !== "done")?.status);
