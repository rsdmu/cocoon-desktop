import type { Attachment, Bilingual, CanvasDoc, ChatMessage, Citation, Comparison, Difference, DocContent } from "@cocoon/shared";
import { clip } from "../language.js";
import { Aborted, check, orStop, type Run } from "../run.js";
import { APART, SAY, STEP } from "../words.js";
import { align, type Aligned, type Found } from "./align.js";
import { asksToCompare, saysVersions, turned } from "./ask.js";
import { olderOf, type Named, type Why } from "./older.js";
import { read, type Piece, type Read } from "./pieces.js";

interface Version extends Named {
  sourcePath: string;
  load(): Promise<{ content: DocContent; warnings: Bilingual[] }>;
}
type Opened = Version & { content: DocContent; warnings: Bilingual[] };
type Loaded = Opened & Read;

/** Under this, two texts are not versions of each other. Less is asked when the person says that they are. */
const VERSIONS = 0.4;
const SAID_VERSIONS = 0.15;
const MOST_LISTED = 200;
/** A sentence longer than this is shown around what changed in it. */
const MOST_TEXT = 1200;
const AROUND = 160;

const isUnchanged = (doc: CanvasDoc): boolean => doc.origin === "file" && doc.revision === doc.savedRevision;

const ofDoc = (doc: CanvasDoc, open: boolean): Version => ({
  name: doc.title,
  open,
  sourcePath: doc.sourcePath && isUnchanged(doc) ? doc.sourcePath : `doc:${doc.id}`,
  load: async () => ({ content: doc.content, warnings: doc.warnings }),
});

function ofFile(run: Run, file: Attachment): Version | null {
  const { files, grants, docs, connectors } = run.deps;
  const named = { name: file.name, open: false };
  switch (file.kind) {
    case "file": {
      const load = async () => files.open(grants.assert(file.path, "read"));
      try {
        return { ...named, sourcePath: grants.assert(file.path, "read"), load };
      } catch {
        return { ...named, sourcePath: file.path, load };
      }
    }
    case "upload":
      return { ...named, sourcePath: `upload:${file.uploadId}`, load: async () => files.openUpload(docs.getUpload(file.uploadId).name, docs.getUpload(file.uploadId).bytes) };
    case "doc":
      return ofDoc(docs.get(file.docId), false);
    case "connector":
      return file.itemId ? {
        ...named,
        sourcePath: `${file.connectorId}:${file.itemId}`,
        load: async () => {
          const { text } = await connectors.read(file, run.signal);
          return { content: { kind: "text", blocks: text.split("\n").filter((line) => line.trim()).map((line, i) => ({ id: `b${i}`, type: "paragraph", runs: [{ text: line }], author: "source" })) }, warnings: [] };
        },
      } : null;
    default:
      return null;
  }
}

const before = (run: Run): ChatMessage[] => run.session.messages.slice(0, run.session.messages.findIndex((m) => m.id === run.live.message.id));

/** The two versions the request is about: two files, or one file and the open document. */
function versionsOf(run: Run): [Version, Version] | null {
  const now = run.input.attachments ?? [];
  const given = now.length ? now : (before(run).slice(0, -1).findLast((m) => m.role === "user" && m.attachments.length)?.attachments ?? []);
  // A phone reads what was sent to the conversation, never a path of the computer.
  const files = given.filter((file) => run.device.kind !== "phone" || file.kind === "upload" || now.length > 0);
  if (files.length < 1 || files.length > 2 || files.length < given.length) return null;
  const found = files.map((file) => ofFile(run, file));
  if (found.some((one) => one === null)) return null;
  const versions = found as Version[];
  if (versions.length === 2) return [versions[0]!, versions[1]!];
  const open = run.doc && ofDoc(run.doc, true);
  return open && open.sourcePath !== versions[0]!.sourcePath ? [open, versions[0]!] : null;
}

async function load(run: Run, version: Version): Promise<Opened | null> {
  const step = run.live.step("read", STEP.reading(version.name));
  try {
    const { content, warnings } = await orStop(run.signal, version.load());
    run.live.mark(step, "done");
    return { ...version, content, warnings };
  } catch (error) {
    if (error instanceof Aborted) throw error;
    run.live.mark(step, "failed");
    return null;
  }
}

/** The part of a long sentence where it changed, with some words before and after. */
function around(text: string, other: string): string {
  if (text.length <= MOST_TEXT) return text;
  let start = 0;
  while (start < other.length && text[start] === other[start]) start += 1;
  let end = 0;
  while (end < other.length - start && end < text.length - start && text[text.length - 1 - end] === other[other.length - 1 - end]) end += 1;
  const from = start <= AROUND ? 0 : text.indexOf(" ", start - AROUND) + 1;
  const to = end <= AROUND ? text.length : text.lastIndexOf(" ", text.length - end + AROUND);
  return clip(`${from > 0 ? "… " : ""}${text.slice(from, Math.max(to, from))}${to < text.length ? " …" : ""}`, MOST_TEXT);
}

const textOf = (pieces: readonly Piece[]): string =>
  pieces.reduce((text, piece, i) => (i === 0 ? piece.text : `${text}${piece.row || piece.part !== pieces[i - 1]!.part ? "\n" : " "}${piece.text}`), "");

function differenceOf({ kind, from, to }: Found, at: number, older: Loaded, newer: Loaded): Difference {
  const [was, is] = [textOf(from), textOf(to)];
  const place = (version: Loaded, pieces: readonly Piece[]): Citation => ({ sourcePath: version.sourcePath, fileName: version.name, location: pieces[0]!.place, excerpt: clip(pieces[0]!.excerpt, 280) });
  return {
    id: `d_${at + 1}`,
    kind,
    before: around(was, is),
    after: around(is, was),
    ...(from.length ? { from: place(older, from) } : {}),
    ...(to.length ? { to: place(newer, to) } : {}),
  };
}

/** What the list does not say, and the person should know. */
function notesOf(versions: readonly [Loaded, Loaded], { found, renumbered, retouched }: Aligned): Bilingual[] {
  const [older, newer] = versions;
  const warnings = new Map<string, { words: Bilingual; names: Set<string> }>();
  for (const { name, warnings: said } of versions) {
    for (const words of said) {
      const one = warnings.get(words.en) ?? { words, names: new Set() };
      one.names.add(name);
      warnings.set(words.en, one);
    }
  }
  return [
    ...(found.length > MOST_LISTED ? [APART.more(found.length - MOST_LISTED)] : []),
    ...(renumbered ? [APART.renumbered(renumbered)] : []),
    ...(retouched ? [APART.retouched(retouched)] : []),
    ...(older.pictures || newer.pictures ? [APART.pictures] : []),
    ...(older.margins || newer.margins ? [APART.margins] : []),
    ...(older.loose || newer.loose ? [APART.loose] : []),
    ...versions.flatMap(({ name, silent }) => (silent.length ? [APART.silent(name, silent.slice(0, 12).join(", ") + (silent.length > 12 ? "…" : ""), silent.length > 1)] : [])),
    ...[...warnings.values()].map(({ words, names }) => APART.told([...names].join(" + "), words)),
  ];
}

const TAKEN: Record<Why, (typeof SAY)["olderSaid"]> = { said: SAY.olderSaid, name: SAY.olderName, open: SAY.olderOpen, added: SAY.olderAdded };

/**
 * « What changed? », with two versions of a text. Code finds every difference: no model is needed, and none can invent
 * one. False when the request is something else, or when the two are not versions of each other.
 */
export async function compare(run: Run): Promise<boolean> {
  const { live, locale, request } = run;
  const last = before(run).findLast((m) => m.role === "assistant")?.compared;
  const turn = last && !run.input.attachments?.length ? turned(request, [last.before.fileName, last.after.fileName]) : null;
  const versions = versionsOf(run);
  if (!versions || (turn === null && !asksToCompare(request, versions.map((one) => one.name)))) return false;
  const steps = live.message.steps.length;
  const opened = [await load(run, versions[0]), await load(run, versions[1])];
  const texts = opened.every((one) => one !== null) ? read(opened.map((one) => one.content)) : [];
  const loaded = texts.map((found, i): Loaded | null => found && { ...opened[i]!, ...found });
  const [first, second] = loaded;
  const elsewhere = (): boolean => {
    // The answer that comes instead reads the files again, and says so.
    live.message.steps.length = steps;
    return false;
  };
  if (!first || !second) return elsewhere();
  const empty = loaded.find((one) => !one!.pieces.length);
  if (empty) {
    live.say(SAY.noWords(locale, empty.name));
    return true;
  }
  const { older, why } = last && turn !== null
    ? { older: first.sourcePath === (turn ? last.after : last.before).sourcePath ? 0 : 1, why: "said" as const }
    : olderOf(request, [first, second]);
  const [was, is] = older === 0 ? [first, second] : [second, first];
  const step = live.step("think", STEP.comparing);
  // The steps are shown before the work, which holds everything else.
  await new Promise((resolve) => setImmediate(resolve));
  const aligned = align(was.pieces, is.pieces);
  check(run);
  if (turn === null && aligned.alike < (saysVersions(request) ? SAID_VERSIONS : VERSIONS)) return elsewhere();
  const notes = notesOf([was, is], aligned);
  live.message.compared = {
    before: { sourcePath: was.sourcePath, fileName: was.name },
    after: { sourcePath: is.sourcePath, fileName: is.name },
    differences: aligned.found.slice(0, MOST_LISTED).map((one, i) => differenceOf(one, i, was, is)),
    notes,
  } satisfies Comparison;
  live.mark(step, "done");
  live.say(aligned.found.length ? TAKEN[why](locale, was.name) : (notes.length ? SAY.sameButNotes : SAY.sameWords)(locale));
  return true;
}
