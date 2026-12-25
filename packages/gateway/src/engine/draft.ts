import { newId, runsText, type Block, type CanvasDoc, type DocContent, type DocKind, type DocOp, type Slide } from "@cocoon/shared";
import { cellsOf, stripMarks } from "./markdown.js";
import type { Run } from "./run.js";

type Part = { block: Block } | { slide: Slide };

/**
 * New work that appears on the left while it is written. Each finished block or slide is added
 * at the end of what stands there, so what the person changes in the meantime is kept.
 */
export class Draft {
  doc: CanvasDoc | null = null;
  count = 0;
  private lost = false;

  constructor(
    private readonly run: Run,
    private readonly title: string | undefined,
    private readonly first: (part: Part) => DocContent,
  ) {}

  add(part: Part): void {
    const { run } = this;
    if (run.live.closed || this.lost) return;
    this.count += 1;
    if (!this.doc) {
      const content = this.first(part);
      this.open(content, this.title);
      return;
    }
    const op: DocOp = "slide" in part ? { op: "insert_slide", afterId: this.last(), slide: part.slide } : { op: "insert_block", afterId: this.last(), block: part.block };
    try {
      this.doc = run.deps.docs.apply(this.doc.id, run.deps.docs.get(this.doc.id).revision, [op], { deviceId: "cocoon", author: "cocoon" });
    } catch {
      // The person closed the document: nothing more is written in it.
      this.lost = true;
    }
  }

  /** Changes to what stands there, as long as nobody touched the number of its slides. */
  rework(step: (slides: Slide[]) => DocOp[]): void {
    const { docs } = this.run.deps;
    while (this.doc && !this.lost && !this.run.live.closed) {
      const { content, revision } = docs.get(this.doc.id);
      const ops = content.kind === "slides" && content.slides.length === this.count ? step(content.slides) : [];
      if (!ops.length) return;
      this.doc = docs.apply(this.doc.id, revision, ops, { deviceId: "cocoon", author: "cocoon" });
      if (this.doc.content.kind === "slides") this.count = this.doc.content.slides.length;
    }
  }

  open(content: DocContent, title: string | undefined): void {
    const { run } = this;
    const kind: DocKind = content.kind;
    this.doc = run.deps.docs.start(run.session.id, { kind, content, author: "cocoon", ...(title ? { title } : {}) });
    run.live.message.docId = this.doc.id;
    run.live.save();
  }

  private last(): string | null {
    const { content } = this.run.deps.docs.get(this.doc!.id);
    const list = content.kind === "slides" ? content.slides : content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : [];
    return list.at(-1)?.id ?? null;
  }
}

/** « title | point | point » as a slide; the first of a deck is its title page. */
export function slideOf(line: string, first: boolean, most = 8): Slide | null {
  const parts = cellsOf(line).map((p) => p.replace(/^[-•*]\s*/, "").replace(/^(?:Point|Bullet): (\S)/, (_, first: string) => first.toUpperCase()).trim()).filter(Boolean);
  // « SLIDE 1 — Title »: the form copied, not a title.
  const title = parts.shift()?.replace(/^(?:slide|diapo\w*)\s*\d+\s*(?:[:.–—-]\s*|$)/i, "").replace(/^(?:title|titre)\s*(?::\s*|$)/i, "");
  if (!title) return null;
  const bullets = parts.slice(0, most);
  return { id: newId("s"), layout: first && bullets.length <= 2 ? "title" : "content", title, bullets, notes: "", author: "cocoon" };
}

/** Headings and lists, when a model writes slides as Markdown and forgets the format. */
export function slidesFromMarkdown(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const heading = /^(?:#{1,4}\s+|\*\*(?=(?:slide|diapo)))(.+?)\**:?$/i.exec(line);
    if (heading) out.push(stripMarks(heading[1]!).replace(/^(?:slide|diapo\w*)\s*\d*\s*[:.–-]\s*/i, "").replace(/\|/g, "/"));
    else if (out.length && /^(?:[-*•]|\d+[.)])\s+/.test(line)) out[out.length - 1] += ` | ${stripMarks(line.replace(/^(?:[-*•]|\d+[.)])\s+/, "")).replace(/\|/g, "/")}`;
  }
  return out;
}

/** « Here is the letter: » is for nobody: small models say it before the work. */
export function isPreamble(text: string): boolean {
  return /^(?:here(?:'|’)?s?\b|here is|sure\b|certainly|of course|voici|voilà|bien sûr|d’accord|d'accord)/i.test(text.trim()) && /[:!.]\s*$/.test(text) && text.length < 160;
}

export const dropMarks = (block: Block): Block =>
  "runs" in block ? { ...block, runs: block.runs.map((r) => ({ ...r, text: r.text.replace(/ ?\[\d{1,3}\]/g, "") })) } : block;

export const textOf = (block: Block): string => ("runs" in block ? runsText(block.runs) : "");
