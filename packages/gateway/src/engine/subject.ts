/** The new subject of an email, as the request gives it, and what else the request asks. */
export interface Given {
  subject: string;
  /** What comes before the order, after it and on the other lines: whether something is asked there is for the caller to say. */
  rest: string[];
}

/** Words between quotes are nobody's order: they are hidden while the request is read, letter for letter. */
const QUOTED = /“[^“”]*”|«[^«»]*»|"[^"]*"/g;
const HIDDEN = "\uE000";
const hide = (line: string): string => line.replace(QUOTED, (words) => HIDDEN.repeat(words.length));

const SUBJECT = /\b(?:subject|objet)\b/gi;
const WORD = String.raw`(?!(?:and|then|et|puis)\b)[^\s.,;:!?]+`;
/** « Change the », « renommer l’ », « change the title and the », just before the word « subject ». */
const ORDERED = new RegExp(String.raw`\b(?:chang(?:e|es|ez|er|ing)|set|rewrite|rename|replace|update|put|edit|modify|switch|correct|fix|turn|adjust|translate|remplace[rz]?|modifie[rz]?|mets|mettez|mettre|renomme[rz]?|corrige[rz]?|passe[rz]?|ajuste[rz]?|tradui(?:s|re|sez)|r[eé][eé]cri(?:s|re|vez))(?:\s${WORD}(?:\s(?:and|et)(?=\s(?:the|l)\b))?){0,4}\s?$`, "i");
/** « Add a line about the subject to discuss »: the subject is not the one of the email. */
const ABOUT = /\b(?:about|on|regarding|concerning|sur|concernant)\s(?:(?:the|this|that|an?|l[ea]?|cet|un)\b\s?)?['’]?$/i;
/** « Subject: … », « the subject should be: … », « I'd like the subject changed to … », with no verb before it. */
const NAMED = new RegExp(
  String.raw`^(?: (?:lines?|field))?(?: (?:of|d[eu]) (?:(?:the|this|my|our|ce|mon|notre) )?(?:e-?mail|message|mail|courriel))?` +
    String.raw`(?:(?: (?:has|needs|is|to|be|should|must|will|read|reads|est|sera|devrait|doit|être))*(?: (?:to|pour|par|en)(?: (?:the following|le suivant))?)?\s?:|(?: (?:has|needs|to|be|should|must))* changed to\b)`,
  "i",
);
/** What stands between the subject and its new words. « To » and « à » both, when quotes follow. */
const ANNOUNCED = /\b(?:to|par|pour|en)\b|:|(?:\b(?:with|by|into|as)|(?<=\s)à)\s(?=\uE000)/i;
const LESS_SURE = /(?<=\s)(?:with|by|into|à)(?=\s)/i;
/** Another sentence or another order starts before anything was announced. */
const ELSEWHERE = /[.!?;,](?:\s|$)|\s(?:and|then|et|puis)\s(?!(?:the|l[ea]?)\b)/i;
/** Far enough for any order that a person writes, and little to read for each « subject » of a long text. */
const NEAR = 200;

const EMAIL = String.raw`(?:e-?mail|message|text|body|tone|greeting|closing|signature|ending|rest|paragraphs?|sentences?|lines?)\b`;
const COURRIEL = String.raw`(?:courriel|message|texte|corps|ton|salutations?|signature|fin|reste|paragraphes?|phrases?|lignes?|fautes?)\b`;
/** « … and make it shorter », « … puis ajoute Paul en cc »: said of the email. « Come and fix the rink » is a subject. */
const NEXT_ORDER = new RegExp(
  String.raw`(?:[.!?;,]|\s(?:and|then|et|puis))\s(?:(?:and|then|also|please|et|puis|aussi)\s)*(?=` +
    [
      String.raw`make (?:it|the ${EMAIL})\s(?:\S+\s){0,3}?(?:\w{3,}er\b|(?:more|less)\s\w|short\b|brief\b|formal\b|polite\b|friendly\b)`,
      String.raw`(?:shorten|simplify|proofread|rewrite|rephrase|translate|soften|condense|correct) (?:it\b|(?:the|this) ${EMAIL})`,
      String.raw`(?:add|remove|delete|fix|change|put|move|replace|insert) [^.!?;]{0,60}?(?:\b${EMAIL}|\bb?cc\b|@)`,
      String.raw`(?:rends|rendez|fais|faites)(?:-l[ea]|\s(?:l[ea]\s|l['’])${COURRIEL})\s(?:\S+\s){0,2}?(?:plus|moins|court)`,
      String.raw`(?:raccourci|simplifi|corrige|tradui|réécri|reformule|adouci|condense|abrège)\w*(?:-l[ea]s?\b|\s(?:l[ea]s?\s|l['’]|ce\s)${COURRIEL})`,
      String.raw`(?:ajoute|mets|mettez|enlève|enleve|retire|supprime|change|remplace|modifie)z?\s[^.!?;]{0,60}?(?:\b${COURRIEL}|\bcci?\b|@)`,
    ].join("|") +
    ")",
  "i",
);

/** « to: Visit », « to the following: Visit ». In small letters: « This: a test » is a subject. */
const INTRODUCED = /^(?:(?:the )?following|(?:le )?suivant|this|read|ceci|celui-ci)?\s*:/;
const BEFORE_QUOTES = /^(?:(?:be|read|say|(?:the )?following|this|(?:le )?suivant|ceci|être|dire)\s?:?|:)?\s?(?=\uE000)/i;
const LINKED = /^[\s.,;:!?]*(?:(?:and|then|also|et|puis|aussi)\s)*/i;
const LINK = /(?:[\s,;:]|\b(?:and|then|also|please|et|puis|aussi|can you|could you)\b)+$/i;

/** « Something shorter » is no subject: the model has to find one. */
const VAGUE = /\b(?:better|clearer|shorter|catchier|meilleur|clair|court)\b/i;

/** The new words, cut where the request goes on to something else. */
function wordsOf(given: string): { subject: string; after: string; quoted?: boolean } {
  const masked = hide(given);
  const start = BEFORE_QUOTES.exec(masked)?.[0].length;
  if (start !== undefined) {
    const quoted = new RegExp(QUOTED.source).exec(given.slice(start))![0];
    const after = given.slice(start + quoted.length);
    // « “Swan Lake” tickets » is all of it the subject.
    if (/^\s?(?:$|[.,;!?]|(?:and|then|et|puis|please|instead|plutôt|svp|s['’]il)\b)/i.test(after)) return { subject: quoted.slice(1, -1).trim(), after: after.replace(LINKED, ""), quoted: true };
  }
  const next = NEXT_ORDER.exec(masked.slice(0, 2 * NEAR));
  let subject = given.slice(0, next?.index).replace(INTRODUCED, "").trim();
  if (!hide(subject).includes(HIDDEN)) subject = subject.replace(/^["“«]/, "").replace(/["”»]$/, "").trim();
  return { subject, after: next ? given.slice(next.index + next[0].length) : "" };
}

/** Where the new words start after « subject », or -1. `current` is the subject of today: « from A to B » may name it. */
function announcedAt(after: string, current: string): number {
  const near = after.slice(0, NEAR + current.length);
  const old = current ? near.toLowerCase().indexOf(current.toLowerCase()) : -1;
  if (old >= 0 && !ANNOUNCED.test(near.slice(0, old))) {
    const word = /^\s(?:to|into|with|by|par|pour|en|à)(?=\s)|^\s?:/i.exec(near.slice(old + current.length));
    if (word) return old + current.length + word[0].length;
  }
  const word = ANNOUNCED.exec(near) ?? LESS_SURE.exec(near);
  return word && !ELSEWHERE.test(near.slice(0, word.index)) ? word.index + word[0].length : -1;
}

/**
 * The subject that a request gives: « change the subject to Visit », alone on the line below, or among other orders.
 * Read piece by piece: one rule for all of it would try every way to share out a long run of spaces.
 */
export function subjectIn(request: string, current: string): Given | null {
  const lines = request.split(/[\n\r\u2028\u2029]/).map((line) => line.trim().replace(/(\s)\s+/g, "$1")).filter(Boolean);
  for (const [n, line] of lines.entries()) {
    const masked = hide(line);
    for (const found of masked.matchAll(SUBJECT)) {
      const before = masked.slice(Math.max(0, found.index - NEAR), found.index);
      const order = ORDERED.exec(before);
      const from = found.index + found[0].length;
      const after = masked.slice(from);
      // Without a verb, only at the end of the request: « Subject: … » is also how a pasted email starts.
      const named = order || n < lines.length - 2 ? null : NAMED.exec(after.slice(0, NEAR));
      if (ABOUT.test(before) || !(order || named)) continue;
      const at = named ? named[0].length : announcedAt(after, current);
      if (at < 0) continue;
      const below = !line.slice(from + at).trim().replace(INTRODUCED, "").trim();
      if (!order && n < lines.length - (below ? 2 : 1)) continue;
      const given = below ? lines[n + 1] : line.slice(from + at).trim();
      if (!given) continue;
      const { subject, after: next, quoted } = wordsOf(given);
      if (!subject) continue;
      if (!quoted && VAGUE.test(subject)) return null;
      const starts = order ? order.index : before.search(/(?<=[.!?;]\s)[^.!?;]*$/);
      const head = starts < 0 ? "" : line.slice(0, found.index - before.length + starts);
      return { subject, rest: [...lines.slice(0, n), head.slice(0, -40) + head.slice(-40).replace(LINK, ""), next, ...lines.slice(n + (below ? 2 : 1))].map((one) => one.trim()).filter(Boolean) };
    }
  }
  return null;
}
