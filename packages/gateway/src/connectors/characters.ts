/** Bytes and entities → clean characters, never more than Cocoon keeps of one page. */

export const MAX_TEXT_BYTES = 200 * 1024;
const CUT_MARK = "\n\n[…]";

const LATIN1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const NAMED = new Map<string, string>([
  ...LATIN1.split(" ").map((name, index): [string, string] => [name, String.fromCharCode(160 + index)]),
  ...Object.entries({
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", AMP: "&", LT: "<", GT: ">", QUOT: '"', COPY: "©", REG: "®",
    OElig: "Œ", oelig: "œ", Yuml: "Ÿ", Scaron: "Š", scaron: "š", fnof: "ƒ", circ: "ˆ", tilde: "˜",
    ndash: "–", mdash: "—", horbar: "―", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
    lsaquo: "‹", rsaquo: "›", dagger: "†", Dagger: "‡", bull: "•", hellip: "…", permil: "‰", prime: "′", Prime: "″",
    euro: "€", trade: "™", numero: "№", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", hairsp: "\u200a", numsp: "\u2007",
    larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", minus: "−", le: "≤", ge: "≥", ne: "≠", asymp: "≈", equiv: "≡",
    infin: "∞", radic: "√", sum: "∑", prod: "∏", part: "∂", int: "∫", check: "✓", star: "☆", starf: "★",
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ",
    tau: "τ", phi: "φ", omega: "ω", Delta: "Δ", Sigma: "Σ", Omega: "Ω", num: "#", dollar: "$", percnt: "%", lpar: "(",
    rpar: ")", ast: "*", plus: "+", comma: ",", period: ".", sol: "/", bsol: "\\", colon: ":", semi: ";", equals: "=",
    quest: "?", excl: "!", commat: "@", lsqb: "[", rsqb: "]", lbrack: "[", rbrack: "]", lowbar: "_", lcub: "{", rcub: "}",
    verbar: "|", vert: "|", Tab: "\t", NewLine: "\n", zwnj: "\u200c", zwj: "\u200d",
  }),
]);
/** Old pages write « &nbsp » or « &amp » without the semicolon. */
const LOOSE = new Set(["amp", "lt", "gt", "quot", "nbsp"]);
/** Numbers 128 to 159 mean the Windows characters, not controls. */
const WINDOWS =
  "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(
    /&(?:#[xX]([0-9a-fA-F]{1,8})|#([0-9]{1,8})|([a-zA-Z][a-zA-Z0-9]{1,30}))(;?)/g,
    (whole, hex: string | undefined, decimal: string | undefined, name: string | undefined, end: string) => {
      if (name !== undefined) return end || LOOSE.has(name) ? (NAMED.get(name) ?? whole) : whole;
      const code = hex !== undefined ? parseInt(hex, 16) : parseInt(decimal ?? "", 10);
      if (code >= 128 && code <= 159) return WINDOWS[code - 128];
      const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
      return valid ? String.fromCodePoint(code) : "\ufffd";
    },
  );
}

/** Characters nobody sees could carry words the person never read. */
const UNSEEN =
  /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;

export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(UNSEEN, "");
}

export function capText(text: string, maxBytes = MAX_TEXT_BYTES): string {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  const bytes = Buffer.from(text);
  let end = Math.max(0, maxBytes - Buffer.byteLength(CUT_MARK));
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return bytes.toString("utf8", 0, end) + CUT_MARK;
}

function decodeAs(label: string, bytes: Uint8Array): string {
  const decoder = new TextDecoder(label);
  const text = decoder.decode(bytes);
  // Some versions of Node read windows-1252 as plain Latin-1 and lose « œ » and the quotes.
  return decoder.encoding === "windows-1252"
    ? text.replace(/[\u0080-\u009f]/g, (char) => WINDOWS[char.charCodeAt(0) - 128])
    : text;
}

/** Bytes → characters: byte-order mark, then the header, then `<meta>`, then a good guess. */
export function decodeBytes(bytes: Uint8Array, contentType: string, isHtml: boolean): string {
  let label = /charset\s*=\s*["']?([\w:.-]{1,40})/i.exec(contentType.slice(0, 500))?.[1];
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) label = "utf-8";
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) label = "utf-16le";
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) label = "utf-16be";
  if (!label && isHtml) {
    const head = Buffer.from(bytes.subarray(0, 4096)).toString("latin1");
    label = /<meta\b[^>]{0,300}?charset\s{0,9}=\s{0,9}["']?([\w:.-]{1,40})/i.exec(head)?.[1];
    // A page whose `<meta>` could be read as single bytes is not UTF-16.
    if (label && /^utf-?16/i.test(label)) label = "utf-8";
  }
  if (label) {
    try {
      return decodeAs(label, bytes);
    } catch {
      // An unknown name of charset: guess, as below.
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return decodeAs("windows-1252", bytes);
  }
}

export function plainLine(text: string): string {
  return cleanText(decodeEntities(text.slice(0, 2000))).replace(/\s+/g, " ").trim().slice(0, 300);
}
