/** The new subject of an email, as the request gives it, and what else the request asks. */
export interface Given {
  subject: string;
  /** What comes before the order, after it and on the other lines: whether something is asked there is for the caller to say. */
  rest: string[];
}

/** Words between quotes are nobody's order: they are hidden while the request is read, letter for letter. */
const QUOTED = /“[^“”]*”|«[^«»]*»|"[^"]*"/g;
const HIDDEN = "\uE000";
/** A text pasted with an icon font may hold that letter itself. */
const hide = (line: string): string => line.replace(/\uE000/g, " ").replace(QUOTED, (words) => HIDDEN.repeat(words.length));

const SUBJECT = /\b(?:subject|objet)\b/gi;
const WORD = String.raw`(?!(?:and|then|et|puis)\b)[^\s.,;:!?]+`;
/** « Change the », « renommer l’ », « change the title and the », just before the word « subject ». */
const ORDERED = new RegExp(String.raw`\b(?:chang(?:e|es|ez|er|ing)|set|rewrite|rename|replace|update|put|edit|modify|switch|correct|fix|turn|adjust|translate|remplace[rz]?|modifie[rz]?|mets|mettez|mettre|renomme[rz]?|corrige[rz]?|passe[rz]?|ajuste[rz]?|tradui(?:s|re|sez)|r[eé][eé]cri(?:s|re|vez))(?:\s${WORD}(?:\s(?:and|et)(?=\s(?:the|l)\b))?){0,4}\s?$`, "i");
/** « Don't change the », « without changing the », « change pas l' »: hands off the subject. « Don't forget to change it » asks for it. */
const REFUSED = new RegExp(
  String.raw`(?:(?<!\bwhy )\b(?:do not|don['’]?t|never|not|without|avoid(?:ing)?|instead of|rather than|sans|au lieu de|plutôt que de)\b|(?:^|\s)évite[rz]? de\b|(?<!\bpourquoi )\bne\b|\bn['’])(?!\s?(?:forget|hesitate|delay|oubli|hésit|attendre|tarder|délai))` +
    String.raw`(?:\s?(?!(?:and|then|but|just|only|so|et|puis|mais|juste|seulement|plutôt|donc|alors)\b)[^\s.,;:!?]+){0,3}\s?$`,
  "i",
);
const NOT_IT = /\b(?:not|never|but|pas|jamais|mais)\b/i;
/** « Add a line about the subject to discuss »: the subject is not the one of the email. */
const ABOUT = /\b(?:about|on|regarding|concerning|sur|concernant)\s(?:(?:the|this|that|an?|l[ea]?|cet|un)\b\s?)?['’]?$/i;
/** « Subject: … », « the subject should be: … », « I'd like the subject changed to … », with no verb before it. */
const NAMED = new RegExp(
  String.raw`^(?: (?:lines?|field))?(?: (?:of|d[eu]) (?:(?:the|this|my|our|ce|mon|notre) )?(?:e-?mail|message|mail|courriel))?` +
    String.raw`(?:(?: (?:has|needs|is|to|be|should|must|will|read|reads|est|sera|devrait|doit|être))*(?: (?:to|pour|par|en)(?: (?:the following|le suivant))?)?\s?:|(?: (?:has|needs|to|be|should|must))* changed to\b)`,
  "i",
);
/** « Add a », « give it a », just before « subject: … »: leads to it, and asks nothing else. */
const ADDED = /\b(?:add|give(?: (?:it|this|the (?:e-?mail|message)))?|write|ajoute[rz]?|donne[rz]?(?:-lui)?|[eé]cri(?:s|re|vez))\s(?:(?:an?|the|un)\s|l['’])$/i;
/** What stands between the subject and its new words. « To » and « à » both, when quotes follow. */
const ANNOUNCED = /\b(?:to|par|pour|en)\b|:|(?:\b(?:with|by|into|as)|(?<=\s)à)\s(?=\uE000)/i;
const LESS_SURE = /(?<=\s)(?:with|by|into|à)(?=\s)/i;
/** Another sentence or another order starts before anything was announced. */
const ELSEWHERE = /[.!?;,](?:\s|$)|\s(?:and|then|et|puis)\s(?!(?:the|l[ea]?)\b)/i;
/** Far enough for any order that a person writes, and little to read for each « subject » of a long text. */
const NEAR = 200;

const EMAIL = String.raw`(?:e-?mail|message|text|body|tone|greeting|closing|signature|ending|rest|paragraphs?|sentences?|lines?)\b`;
const COURRIEL = String.raw`(?:courriel|message|texte|corps|ton|salutations?|signature|fin|reste|paragraphes?|phrases?|lignes?|fautes?)\b`;
const THE = String.raw`(?:the|this|that|an?|another|two|three|my) (?:(?:first|second|third|last|opening|closing|final|short|new|whole|friendly|polite) ){0,2}`;
const LE = String.raw`(?:(?:l[ea]s?|une?|ce|cette|mon|ma|deux|trois|quelques)\s|l['’])(?:(?:premi[eè]re?|deuxi[eè]me|troisi[eè]me|derni[eè]re?|petite?|courte?|nouvelle|autre|toute)\s){0,2}`;
const WARMER = String.raw`(?:(?:a|bit|little|lot|much|even|slightly|sound|un|peu|beaucoup|bien)\s){0,3}(?:(?:short|long|simpl|clear|warm|soft|friendli|kind|strong|light|nic|firm|gentl|calm|polit|tight|smooth)er\b|(?:more|less|plus|moins)\s\w|(?:short|brief|formal|polite|friendly)\b)`;
/** « … and make it shorter », « … puis ajoute une phrase »: the verb is said of a part of the email. « Come and fix the rink » is a subject. */
const NEXT_ORDER = new RegExp(
  String.raw`(?:[.!?;,]|\s(?:and|then|et|puis))\s(?:(?:and|then|also|please|et|puis|aussi)\s)*(?=` +
    [
      String.raw`make (?:it|${THE}${EMAIL})\s${WARMER}`,
      String.raw`(?:shorten|simplify|proofread|rewrite|rephrase|translate|soften|condense) it\b`,
      String.raw`(?:shorten|simplify|proofread|rewrite|rephrase|translate|soften|condense|correct|add|remove|delete|fix|change|move|replace|insert) ${THE}${EMAIL}`,
      String.raw`(?:fix|correct) the (?:typos?|spelling|grammar)\b`,
      String.raw`(?:add|put) (?:\S*@\S|(?:\S+\s){1,6}?(?:in|to|on) b?cc\b)`,
      String.raw`(?:rends|rendez|rendre|fais|faites)(?:-l[ea]|\s${LE}${COURRIEL})\s${WARMER}`,
      String.raw`l[ea] rendre\s${WARMER}`,
      String.raw`(?:raccourci(?:s|r|ssez)|simplifie[rz]?|tradui(?:s|re|sez)|réécri(?:s|re|vez)|reformule[rz]?|adouci(?:s|r|ssez)|condense[rz]?)-l[ea]s?\b`,
      String.raw`l[ea]s?\s(?:raccourcir|simplifier|traduire|réécrire|reformuler|adoucir|condenser)\b`,
      String.raw`(?:raccourci(?:s|r|ssez)|simplifie[rz]?|tradui(?:s|re|sez)|réécri(?:s|re|vez)|reformule[rz]?|adouci(?:s|r|ssez)|condense[rz]?|corrige[rz]?|ajoute[rz]?|enl[eè]ve[rz]?|retire[rz]?|supprime[rz]?|change[rz]?|remplace[rz]?|modifie[rz]?)\s${LE}${COURRIEL}`,
      String.raw`(?:ajoute[rz]?|mets|mettez|mettre)\s(?:\S*@\S|(?:\S+\s){1,6}?en cci?\b)`,
    ].join("|") +
    ")",
  "gi",
);
/** « Change the message of your voicemail »: said to the person who gets the email. « Le ton » is another word. */
const TO_READER = /\b(?:your|ta|tes|votre|vos)\b|(?<!\b(?:le|un|du|au|ce|de) )\bton\b/i;

/** « to: Visit », « to the following: Visit ». In small letters: « This: a test » is a subject. */
const INTRODUCED = /^(?:(?:the )?following|(?:le )?suivant|this|read|ceci|celui-ci)?\s*:/;
const BEFORE_QUOTES = /^(?:(?:be|read|say|(?:the )?following|this|(?:le )?suivant|ceci|être|dire)\s?:?|:)?\s?(?=\uE000)/i;
const LINKED = /^[\s.,;:!?]*(?:(?:and|then|also|et|puis|aussi)\s)*/i;
const LINK = /(?:[\s,;:]|\b(?:and|then|also|please|et|puis|aussi|can you|could you)\b)+$/i;

/** « Something shorter » is no subject: the model has to find one. */
const VAGUE = /\b(?:better|clearer|shorter|catchier|meilleur|clair|court)\b/i;
/** « More polite », « a question », in small letters: how it should be, not what it is. « More hours » is a subject. */
const HOW = /^(?:something|anything|quelque chose|be|être|include|sound|match|reflect|more|less|plus|moins|one that|(?:an?|une) (?:question|short|simple|warm|friendly|polite)|(?:the )?same)(?![\p{L}])/u;
/** « Mets l'objet en français »: a language, and nothing more. */
const A_LANGUAGE = /^(?:french|english|fran[cç]ais|anglais)[\s.!]*$/i;
/** « Could you change the subject to Visit? »: the question is not the subject's own. */
const COULD = /\b(?:(?:can|could|would|will) (?:you|we)|possible|(?:peux|pourrais|veux)[- ]tu|(?:tu|on) (?:peux|peut|pourrais|pourrait)|vous (?:pouvez|pourriez)|(?:pouvez|pourriez|voulez)[- ]vous)\b/i;
const A_QUESTION = /^(?:who|what|when|where|why|how|which|is|are|do|does|did|can|could|will|would|shall|should|have|has|any|qui|que|quoi|quand|où|comment|pourquoi|combien|quel|est-ce|as-tu|avez-vous|\S+-(?:tu|vous|ils?|elles?|on))(?=[\s?]|$)|^qu['’]/i;

/** Where the request goes on to something else: a cut subject is worse than one that is too long. */
function nextOrder(masked: string): { index: number; end: number } | null {
  for (const found of masked.slice(0, 2 * NEAR).matchAll(NEXT_ORDER)) {
    const end = found.index + found[0].length;
    if (!TO_READER.test(masked.slice(end, end + NEAR).split(/[.!?;]/)[0]!)) return { index: found.index, end };
  }
  return null;
}

/** The new words, without what follows them. */
function wordsOf(given: string): { subject: string; after: string; quoted?: boolean } {
  const masked = hide(given);
  const start = BEFORE_QUOTES.exec(masked)?.[0].length;
  const quoted = start === undefined ? undefined : new RegExp(QUOTED.source).exec(given.slice(start))?.[0];
  if (start !== undefined && quoted) {
    const after = given.slice(start + quoted.length);
    // « “Swan Lake” tickets » is all of it the subject.
    if (/^\s?(?:$|[.,;!?]|(?:and|then|et|puis|please|instead|plutôt|svp|s['’]il)\b)/i.test(after)) return { subject: quoted.slice(1, -1).trim(), after: after.replace(LINKED, ""), quoted: true };
  }
  const next = nextOrder(masked);
  let subject = given.slice(0, next?.index).replace(INTRODUCED, "").trim();
  if (!hide(subject).includes(HIDDEN)) subject = subject.replace(/^["“«]/, "").replace(/["”»]$/, "").trim();
  return { subject, after: next ? given.slice(next.end) : "" };
}

/** What stands before the order on its line. « Is it possible to », « let's » only lead to it, unless they hold a change of their own. */
function headOf(lead: string, isChange: (words: string) => boolean): string {
  const links = [...lead.slice(-NEAR).matchAll(/[.!?;,:]\s|\s(?:and|then|also|but|et|puis|aussi|mais)(?=\s|$)/gi)];
  const last = links.at(-1);
  const cut = last ? Math.max(0, lead.length - NEAR) + last.index + last[0].length : 0;
  const head = isChange(lead.slice(cut)) ? lead : lead.slice(0, cut);
  return head.slice(0, -40) + head.slice(-40).replace(LINK, "");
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

const AND_MORE = /,(?! *(?:change|fix|improve|corrige|am[eé]liore|refai[st])[rz]?[- ](?:it|le|[cç]a)[\s.!]*$)|\.\s|\s(?:and|et|but|mais)\s/i;

/** « Add a subject », « make the subject clearer »: the model finds it, and nothing else is asked. */
export function asksOnlySubject(request: string): boolean {
  const found = AND_MORE.test(request) ? null : new RegExp(SUBJECT.source, "i").exec(request);
  const before = found && request.slice(0, found.index);
  return before !== null && !ABOUT.test(before) && !REFUSED.test(before);
}

/**
 * The subject that a request gives: « change the subject to Visit », alone on the line below, or among other orders.
 * Read piece by piece: one rule for all of it would try every way to share out a long run of spaces.
 */
export function subjectIn(request: string, current: string, isChange: (words: string) => boolean): Given | null {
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
      if (order && (NOT_IT.test(order[0]) || REFUSED.test(before.slice(0, order.index)))) continue;
      const at = named ? named[0].length : announcedAt(after, current);
      if (at < 0) continue;
      const below = !line.slice(from + at).trim().replace(INTRODUCED, "").trim();
      if (!order && n < lines.length - (below ? 2 : 1)) continue;
      const lead = line.slice(0, found.index - before.length + (order ? order.index : before.length)).replace(ADDED, "");
      let given = (below ? lines[n + 1] : line.slice(from + at).trim()) ?? "";
      if (COULD.test(lead.slice(-NEAR)) && !A_QUESTION.test(given)) given = given.replace(/\s?\?$/, "");
      const { subject, after: next, quoted } = wordsOf(given);
      if (!subject) continue;
      if (!quoted && (VAGUE.test(subject) || HOW.test(subject) || A_LANGUAGE.test(subject))) return null;
      return { subject, rest: [...lines.slice(0, n), headOf(lead, isChange), next, ...lines.slice(n + (below ? 2 : 1))].map((one) => one.trim()).filter(Boolean) };
    }
  }
  return null;
}
