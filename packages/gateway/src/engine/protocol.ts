/**
 * The lines a model writes to act. One line, one act; what is not an act is a word for the person.
 *   REPLACE b3: …   INSERT AFTER b3: …   DELETE b5   CELL Sheet1!C8: =SUM(C2:C7)
 *   SLIDE: title | bullet | bullet       USE plugin/tool {json}
 * Tolerant to bold marks, bullets, brackets and French keywords.
 */
export type Directive =
  | { act: "replace"; id: string; text: string }
  | { act: "insert"; id: string; before: boolean; text: string }
  | { act: "delete"; id: string }
  | { act: "cell"; sheet: string | null; ref: string; value: string }
  | { act: "slide"; text: string }
  | { act: "use"; tool: string; args: string };

const LEAD = /^[\s>*`#•-]*/;
const ID = String.raw`[\[(*\x60]*([bs]\d{1,5}|START|END|DEBUT|DÉBUT|FIN)[\])*\x60]*`;
const REPLACE = new RegExp(String.raw`^(?:REPLACE|REMPLACER?|REMPLACEZ)\s+${ID}\s*(?::|->|=>|WITH:?|PAR:?)\s*(.*)$`, "i");
const INSERT = new RegExp(String.raw`^INS[EÉ]RE?R?T?Z?\s+(AFTER|BEFORE|APR[EÈ]S|AVANT)\s+${ID}\s*(?::|->|=>)\s*(.*)$`, "i");
const DELETE = new RegExp(String.raw`^(?:DELETE|REMOVE|SUPPRIMER?|SUPPRIMEZ)\s+${ID}\s*[.:]?\s*$`, "i");
const CELL = /^CELL(?:ULE)?\s+(?:'?([^!:]{1,64}?)'?!)?\$?([A-Z]{1,3})\$?(\d{1,6})\s*(?::\s*|(?==))(.*)$/i;
const SLIDE = /^(?:SLIDE|DIAPO(?:SITIVE)?)\s*\d*\s*[:.]\s*(.*)$/i;
const USE = /^USE\s+([\w.-]+\/[\w.-]+)\s*(\{.*)?$/i;
/** What could still become one of the lines above. */
const MAYBE = /^(?:REPLACE|REMPLACER|REMPLACEZ|INSERT|INSERER|INSÉRER|INSEREZ|INSÉREZ|DELETE|REMOVE|SUPPRIMER|SUPPRIMEZ|CELL|CELLULE|SLIDE|DIAPO|DIAPOSITIVE|USE)$/;

export function parseLine(raw: string): Directive | null {
  const line = raw.replace(LEAD, "").replace(/\*\*(?=\s*:)|(?<=:)\*\*/g, "").replace(/`\s*$/, "").trimEnd();
  let m = REPLACE.exec(line);
  if (m) return { act: "replace", id: m[1]!.toLowerCase(), text: m[2]! };
  m = INSERT.exec(line);
  if (m) return { act: "insert", id: m[2]!.toLowerCase(), before: /^(before|avant)$/i.test(m[1]!), text: m[3]! };
  m = DELETE.exec(line);
  if (m) return { act: "delete", id: m[1]!.toLowerCase() };
  m = CELL.exec(line);
  if (m) return { act: "cell", sheet: m[1]?.trim() || null, ref: `${m[2]!.toUpperCase()}${m[3]}`, value: m[4]!.trim() };
  // « ## Slide 1: Safety » is a heading of Markdown, its points come on the next lines.
  m = /^\s*#/.test(raw) && !raw.includes("|") ? null : SLIDE.exec(line);
  if (m) return { act: "slide", text: m[1]!.trim() };
  m = USE.exec(line);
  if (m) return { act: "use", tool: m[1]!, args: m[2] ?? "{}" };
  return null;
}

/** True while the start of a line may still turn into an act: it is held back, not shown. */
function mayAct(start: string): boolean {
  const line = start.replace(LEAD, "");
  if (!line) return true;
  const word = /^[\p{L}]*/u.exec(line)![0];
  if (!word) return false;
  const upper = word.toUpperCase();
  if (word === line) return ["REPLACE", "REMPLACER", "REMPLACEZ", "INSERT", "INSERER", "INSÉRER", "DELETE", "REMOVE", "SUPPRIMER", "CELLULE", "SLIDE", "DIAPOSITIVE", "USE"].some((k) => k.startsWith(upper));
  if (!MAYBE.test(upper)) return false;
  // « Replace the date » is a sentence; « REPLACE b3 » is an act.
  const rest = line.slice(word.length);
  if (/^SLIDE$|^DIAPO/.test(upper)) return /^\s*\d*\s*(?:[:.].*)?$/.test(rest);
  if (/^CELL/.test(upper)) return /^\s+\S*(?:\s+\S*)?!?.{0,40}$/.test(rest) && !/^\s+(?:is|are|the|est|la|le)\b/i.test(rest);
  if (/^INS/.test(upper)) return /^\s+(?:(?:A|AF|AFT|AFTE|AFTER|AP|APR|APR[EÈ]|APR[EÈ]S|B|BE|BEF|BEFO|BEFOR|BEFORE|AV|AVA|AVAN|AVANT)|(?:AFTER|APR[EÈ]S|BEFORE|AVANT)\s+[\[(*`]*(?:[bs]\d*|S|ST|STAR|START.*|E|EN|END.*|F|FI|FIN.*|[bs]\d+.*))?$/i.test(rest);
  if (upper === "USE") return /^\s+[\w.-]*(?:\/.*)?$/.test(rest);
  return /^\s+[\[(*`]*(?:[bs]\d*|[bs]\d+\W.*|S|ST|STA|STAR|START.*|E|EN|END.*)?$/i.test(rest);
}

export interface Parsed {
  chat: string;
  acts: Directive[];
}

/**
 * Splits a stream into words for the person and acts for the code. An act that spans several
 * lines (a table, a list) goes on until an empty line or the next act.
 */
export class LineProtocol {
  private line = "";
  private open: Extract<Directive, { act: "replace" | "insert" }> | null = null;
  private showing = false;
  private over = false;

  /** `stopAtUse`: what a model writes after calling a tool is an invented result, never read. */
  constructor(private readonly stopAtUse = false) {}

  push(delta: string): Parsed {
    const out: Parsed = { chat: "", acts: [] };
    if (this.over) return out;
    this.line += delta;
    for (let at = this.line.indexOf("\n"); at >= 0; at = this.line.indexOf("\n")) {
      const line = this.line.slice(0, at);
      this.line = this.line.slice(at + 1);
      this.take(line, true, out);
      if (this.over) return out;
    }
    if (this.line && (this.showing || (!this.open && !mayAct(this.line)))) {
      out.chat += this.line;
      this.line = "";
      this.showing = true;
    }
    return out;
  }

  end(): Parsed {
    const out: Parsed = { chat: "", acts: [] };
    if (this.over) return out;
    if (this.line) this.take(this.line, false, out);
    this.line = "";
    this.close(out);
    return out;
  }

  private take(line: string, newline: boolean, out: Parsed): void {
    if (this.showing) {
      out.chat += line + (newline ? "\n" : "");
      this.showing = !newline;
      return;
    }
    const act = parseLine(line);
    if (act) {
      this.close(out);
      if (act.act === "replace" || act.act === "insert") this.open = act;
      else out.acts.push(act);
      this.over = this.stopAtUse && act.act === "use";
      return;
    }
    if (this.open) {
      if (line.trim() && !/^\s*```/.test(line)) this.open.text += `${this.open.text ? "\n" : ""}${line}`;
      else this.close(out);
      return;
    }
    if (/^\s*```\w*\s*$/.test(line)) return;
    out.chat += line + (newline ? "\n" : "");
  }

  private close(out: Parsed): void {
    if (this.open) out.acts.push(this.open);
    this.open = null;
  }
}

/** `{…}` as a small model writes it: single quotes and a trailing comma are forgiven. */
export function parseArgs(raw: string): Record<string, unknown> | null {
  const text = raw.trim().slice(0, 20_000);
  const end = text.lastIndexOf("}");
  if (end < 0) return null;
  const body = text.slice(0, end + 1);
  for (const attempt of [body, body.replace(/,\s*}/g, "}"), body.replace(/'/g, '"').replace(/,\s*}/g, "}")]) {
    try {
      const value: unknown = JSON.parse(attempt);
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // The next, more forgiving reading is tried.
    }
  }
  return null;
}
