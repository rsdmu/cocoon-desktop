// What code can say of an answer. It shares no code with the checks of the product: they must
// not be marked by their own rules. What code cannot decide is « undecided », never a pass.
const MONTHS = {
  january: 1, janvier: 1, jan: 1, janv: 1,
  february: 2, fevrier: 2, feb: 2, fev: 2, fevr: 2,
  march: 3, mars: 3, mar: 3,
  april: 4, avril: 4, apr: 4, avr: 4,
  may: 5, mai: 5,
  june: 6, juin: 6, jun: 6,
  july: 7, juillet: 7, jul: 7, juil: 7,
  august: 8, aout: 8, aug: 8, aou: 8,
  september: 9, septembre: 9, sep: 9, sept: 9,
  october: 10, octobre: 10, oct: 10,
  november: 11, novembre: 11, nov: 11,
  december: 12, decembre: 12, dec: 12,
};
const MONTH_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WEEKDAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)";
const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\u00a0\u202f]/g, " ").replace(/[’‘]/g, "'");
const month = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

function splitCsvLine(line) {
  const fields = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) { fields.push(cur); cur = ""; }
    else cur += ch;
  }
  fields.push(cur);
  return fields;
}

function figuresOfChunk(text, found, percents) {
  let rest = plain(text).replace(/\[p?\d+\]/g, " ").replace(/^\s*\d+[.)]\s+/gm, " ");
  const take = (pattern, read) => {
    rest = rest.replace(pattern, (...m) => {
      const val = read(m);
      if (val === null) return m[0];
      for (const one of Array.isArray(val) ? val : [val]) found.add(one);
      return " ; ";
    });
  };
  const clock = (h, m, half) => {
    if (h > 23 || m > 59) return null;
    const hr = half?.[0] === "p" && h < 12 ? h + 12 : half?.[0] === "a" && h === 12 ? 0 : h;
    return `t${hr}:${m}`;
  };
  // ISO dates (YYYY-MM-DD) emit both calendar date and year so ISO cells match natural-language dates.
  take(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/g, (m) => {
    const mo = +m[2], dy = +m[3];
    return dy >= 1 && dy <= MONTH_DAYS[mo] ? [`d${mo}-${dy}`, `n${+m[1]}`] : null;
  });
  // Time ranges sharing one a.m./p.m. suffix: "3:30 to 9 p.m." -> t15:30, t21:0; "10 to 1 p.m." -> t10:0, t13:0.
  take(/\b(\d{1,2})(?::(\d{2}))?\s*(?:to|–|-)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/g, (m) => {
    const h1 = +m[1], h2 = +m[3], half2 = m[5];
    const half1 = half2 === "p" && h1 > h2 && h1 < 12 ? "a" : half2;
    const a = clock(h1, +(m[2] ?? 0), half1), b = clock(h2, +(m[4] ?? 0), half2);
    return a && b ? [a, b] : null;
  });
  // "noon to 4" -> t12:0 and t16:0.
  take(/\bnoon\s+(?:to|–|-)\s+(\d{1,2})(?::(\d{2}))?\b(?!\s*[ap]\.?m)/g, (m) => {
    const h = +m[1], min = +(m[2] ?? 0);
    return h >= 1 && h <= 11 ? ["t12:0", `t${h + 12}:${min}`] : null;
  });
  take(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/g, (m) => clock(+m[1], +(m[2] ?? 0), m[3]));
  take(/\b(\d{1,2}):(\d{2})\b/g, (m) => clock(+m[1], +m[2]));
  // French clock hours ("14 h 30", "10 h"): reject decimal hours like "7.75 h" and hours > 23.
  take(/(?<![.,\d])\b(\d{1,2})\s?h(?:\s?(\d{2}))?\b(?!\w)/g, (m) => clock(+m[1], +(m[2] ?? 0)));
  // Date ranges sharing one month name (with optional weekday before 2nd day: "Mardi 9 au jeudi 11 juin 2026").
  take(new RegExp(`\\b(\\d{1,2})(?:er)?\\s*(?:to|–|-|au|a)\\s*(?:${WEEKDAY}\\s+)?(\\d{1,2})(?:er)?\\s+(${month})\\.?\\b`, "g"), (m) => {
    const mo = MONTHS[m[3]], d1 = +m[1], d2 = +m[2];
    return d1 >= 1 && d1 <= MONTH_DAYS[mo] && d2 >= 1 && d2 <= MONTH_DAYS[mo] ? [`d${mo}-${d1}`, `d${mo}-${d2}`] : null;
  });
  take(new RegExp(`\\b(${month})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|–|-)\\s*(?:${WEEKDAY}\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![.,]\\d|\\d|\\s*%)`, "g"), (m) => {
    const mo = MONTHS[m[1]], d1 = +m[2], d2 = +m[3];
    return d1 >= 1 && d1 <= MONTH_DAYS[mo] && d2 >= 1 && d2 <= MONTH_DAYS[mo] ? [`d${mo}-${d1}`, `d${mo}-${d2}`] : null;
  });
  // Month-name dates: require valid day (1..MONTH_DAYS[m]) and reject decimals/percents ("Janvier 70,5", "Janvier 12 %", "October 33.5%").
  take(new RegExp(`\\b(${month})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![.,]\\d|\\d|\\s*%)`, "g"), (m) => {
    const mo = MONTHS[m[1]], dy = +m[2];
    return dy >= 1 && dy <= MONTH_DAYS[mo] ? `d${mo}-${dy}` : null;
  });
  take(new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${month})\\.?\\b`, "g"), (m) => {
    const mo = MONTHS[m[2]], dy = +m[1];
    return dy >= 1 && dy <= MONTH_DAYS[mo] ? `d${mo}-${dy}` : null;
  });
  // Explicit percentage tokens (recorded both as nX and in `percents` so rounding tolerance applies ONLY to percentages, never money!).
  take(/\b(\d+(?:[.,]\d+)?)\s*%/g, (m) => {
    const num = Number(m[1].replace(",", "."));
    percents.add(num);
    return `n${num}`;
  });
  take(/\b\d{1,3}(?:[ ,]\d{3})+(?:[.,]\d{1,2})?\b|\b\d+(?:[.,]\d+)?\b/g, (m) => {
    const raw = m[0].replace(/[ ,](?=\d{3}(?:\D|$))/g, "").replace(",", ".");
    return `n${Number(raw)}`;
  });
}

function parseFigures(text, { csv = false } = {}) {
  const found = new Set(), percents = new Set();
  if (csv) {
    for (const line of String(text).split(/\r?\n/)) {
      for (const cell of splitCsvLine(line)) figuresOfChunk(cell, found, percents);
    }
  } else {
    figuresOfChunk(String(text), found, percents);
  }
  return { found, percents };
}

/** Times, dates and figures, written alike in both languages. When `csv` is true, splits CSV columns so commas never merge adjacent cells. */
export const figures = (text, opts) => parseFigures(text, opts).found;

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
const TAIL = /(?:^|\n)(?!\s*[-*•]\s*notes?\s+from\b)\W*(?:notes?|remarques?|explanation|explications?|key changes|verification|changements|a few notes|quelques notes)\b[^\n]{0,60}(?::|\n)|(?:let me know if you|would you like me to|n'hesitez pas a me (?:dire|demander)|souhaitez-vous que je)/;
const BROKEN = /#(?:REF!|NAME\?|VALUE!|DIV\/0!|N\/A|NUM!|NULL!)/;
const NOT = /\b(?:not|never|no|without|instead|avoid|ne|n'|pas|sans|jamais|aucun\w*|eviter)\b/;

/** Strip ONLY unambiguous structural meta-counts, rounding-gap notes, and optional parentheticals from rubric checks (never real quantities or currency). */
function checkRequiredText(check) {
  return plain(check)
    .replace(/\([^)]*(?:if\b|gap\b|ecart\b|rounding|arrondi|one decimal|with a title|open days?|bills?|factures?|outings?|sorties?|free\b|owed\b|total\s+\d+)[^)]*\)/g, " ")
    .replace(/\bwhen given:[^;\n]*/g, " ")
    .replace(/\b(?:if\s+(?:the\s+)?(?:goals|others|income|total)\b[^.;\n]*)/g, " ")
    .replace(/\b(?:paye|en retard|partiel|impaye)\s*\(\d+\)/g, " ")
    .replace(/\b(?:or|ou)\s+\d+\s+plus\s+a\s+title\s+slide\b/g, " ")
    .replace(/\b\d+(?:\s*(?:to|-|or|a|ou)\s*\d+)?\s+(?:slides?|diapos?(?:itives?)?|date columns?|steps?|etapes?)\b/g, " ")
    .replace(/\b(?:the|its|exactly|roughly|within)\s+\d+\s+(?:rows?|lignes?|products?|produits?|orders?|commandes?|players?|joueurs?|words?|mots?|rule slides?)\b/g, " ")
    .replace(/\b\d+\s+words?\s+at\s+most\b/g, " ")
    .replace(/\bover\s+\d+\s+trips?\b/g, " ")
    .replace(/\badd up to 100\s*%/g, " ");
}

/** Extract explicit slide-count upper bound from rubric checks when present (e.g. "7 slides at most", "The final deck has 5 slides"). */
function maxSlidesOf(checks) {
  let limit = null;
  for (const c of checks ?? []) {
    const p = plain(c);
    const m = /\b(\d+)\s+(?:rule\s+)?slides?\s+at\s+most\b/.exec(p)
      ?? /\b(?:or|so)\s+(\d+)\s+slides?\s+with\s+a\s+title\b/.exec(p)
      ?? /\bfinal\s+deck\s+has\s+(?:the\s+same\s+)?(\d+)\s+slides?\b/.exec(p);
    if (m) limit = limit === null ? +m[1] : Math.min(limit, +m[1]);
  }
  return limit;
}

/** item: a case. output: the answer text judged. */
export function score(item, output, failure = null) {
  const isCsv = Boolean(item.file?.endsWith(".csv") || item.files?.some((f) => f.endsWith(".csv")));
  const srcText = [...(item.passages ?? []), ...(item.doc?.paragraphs ?? []), ...(item.earlier ?? []).flat(), ...item.turns].join("\n");
  const givenParsed = parseFigures((item.passages ?? []).join("\n"), { csv: isCsv });
  const ctxParsed = parseFigures([...(item.doc?.paragraphs ?? []), ...(item.earlier ?? []).flat(), ...item.turns].join("\n"));
  const given = new Set([...givenParsed.found, ...ctxParsed.found]);
  const wantedChecks = (item.checks ?? []).filter((c) => !NOT.test(plain(c)));
  const wantedParsed = wantedChecks.map((c) => parseFigures(checkRequiredText(c)));
  const wanted = wantedParsed.flatMap((p) => [...p.found]);
  const wantedPcts = new Set(wantedParsed.flatMap((p) => [...p.percents]));
  const checksParsed = (item.checks ?? []).map((c) => parseFigures(c));
  const known = new Set([...given, ...checksParsed.flatMap((p) => [...p.found])]);
  const knownPcts = new Set([...givenParsed.percents, ...ctxParsed.percents, ...checksParsed.flatMap((p) => [...p.percents])]);
  const saidParsed = parseFigures(output);
  const said = saidParsed.found;
  const saidPcts = [...saidParsed.percents];
  const saidNums = [...said].filter((f) => f[0] === "n").map((f) => +f.slice(1));
  const knownNums = [...known].filter((f) => f[0] === "n").map((f) => +f.slice(1));
  const hasThousandsScale = /\b(?:thousand|mille)\b/i.test(output) || /\b(?:thousand|mille)\b/i.test(srcText);
  const allowsPctRounding = (item.checks ?? []).some((c) => /%|percent|pourcent|one decimal|rounding|arrondi/i.test(c));

  // « 34,806 thousand » is 34 806 000, and « step 2 » is not a claim.
  const backed = (f) => {
    if (known.has(f) || known.has(`${f}000`)) return true;
    if (f[0] !== "n") return false;
    const x = +f.slice(1);
    if (Number.isInteger(x) && x <= 5) return true;
    if (hasThousandsScale && knownNums.some((k) => k >= 1000 && Math.abs(x * 1000 - k) < 1e-6)) return true;
    // Allow exact 1-/2-decimal percentages ONLY when the output token itself is a `%` matching a known `%` rounding target.
    if (allowsPctRounding && saidParsed.percents.has(x) && !Number.isInteger(x)) {
      if ([...knownPcts].some((k) => Math.round(x) === k || Math.round(x * 10) / 10 === k)) return true;
    }
    return false;
  };
  const stated = (f) => {
    if (said.has(f) || (/^n\d+000$/.test(f) && said.has(f.slice(0, -3)))) return true;
    if (f[0] !== "n") return false;
    const x = +f.slice(1);
    if (hasThousandsScale && x >= 1000 && saidNums.some((y) => Math.abs(y * 1000 - x) < 1e-6)) return true;
    // Allow 2-dec percentage matching 1-dec rubric percentage (55.71% -> 55.7%), or 1-/2-dec `%` matching rounded int `%` (39.5% -> 40%).
    if (wantedPcts.has(x)) {
      if (!Number.isInteger(x) && Math.abs(x * 10 - Math.round(x * 10)) < 1e-6 && saidPcts.some((y) => Math.round(y * 10) / 10 === x)) return true;
      if (allowsPctRounding && Number.isInteger(x) && saidPcts.some((y) => !Number.isInteger(y) && Math.round(y) === x)) return true;
    }
    return false;
  };

  const speaks = language(output);
  const text = plain(output).trim();
  const maxSlides = item.task === "slides" ? maxSlidesOf(item.checks) : null;
  const slideCount = maxSlides !== null ? (output.match(/^## /gm) ?? []).length : 0;
  const verdict = {
    runtime: failure || !text ? "fail" : "pass",
    formulas: item.task === "sheet" ? (BROKEN.test(output) ? "fail" : "pass") : "undecided",
    lost: wanted.length ? (wanted.every(stated) ? "pass" : "fail") : "undecided",
    // A sheet works out new figures: that is its use. What a file of the case holds is not read here.
    invented: said.size && item.task !== "sheet" && !item.files ? ([...said].every(backed) ? "pass" : "fail") : "undecided",
    language: speaks ? (speaks === item.target ? "pass" : "fail") : "undecided",
    commentary: item.task === "docqa" ? "undecided" : TAIL.test(text) ? "fail" : "pass",
    ...(maxSlides !== null && slideCount > 0 ? { slides: slideCount <= maxSlides ? "pass" : "fail" } : {}),
  };
  return { ...verdict, ok: !Object.values(verdict).includes("fail"), lead: LEAD.test(text), words: text.split(/\s+/).filter(Boolean).length };
}

/** The last answer as it is judged: the document when there is one, or the words of the conversation (all turns joined for multi-turn chat/Q&A, while validating every turn's runtime & final turn's language). */
export const markOf = (item, turns) => {
  const last = turns.at(-1);
  const badStatus = turns.find((turn) => turn.status !== "done")?.status;
  const emptyTurn = turns.some((turn) => !(turn.doc?.text || turn.chat || "").trim()) ? "empty" : null;
  const multiChat = !last.doc?.text && turns.every((t) => !t.doc?.text);
  const output = last.doc?.text || (multiChat ? turns.map((t) => t.chat).filter(Boolean).join("\n\n") : last.chat);
  const res = score(item, output, badStatus || emptyTurn);
  if (multiChat && turns.length > 1) {
    const lastLang = language(last.chat || "");
    if (lastLang && lastLang !== item.target) {
      res.language = "fail";
      res.ok = false;
    }
  }
  return res;
};
