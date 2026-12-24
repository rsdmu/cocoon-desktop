import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { actions, setSelection, useLocale, useSelection } from "../../../client/store.js";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { useNarrow } from "@cocoon/kit";
import { hear, tell } from "../../areas.js";
import { BlockView, firstWords, type BlockActs } from "./BlockView.js";
import { EditorCore } from "./core.js";
import { quoted } from "./dom.js";
import { attachInput, enter } from "./input.js";
import { blockLanguage, languageOf } from "./language.js";
import { caret, emptyParagraph, indexOf, isText, lengthOf } from "./model.js";
import { layOut, type Item, type Proposal } from "./proposals.js";
import type { BlocksEditorProps } from "./props.js";
import { Rail } from "./Rail.js";
import { SelectionBar } from "./SelectionBar.js";
import "./Text.css";

export type { BlocksEditorProps } from "./props.js";

const HELD = "cv-kept";

/** Blocks of words to write in, with the proposals of Cocoon where they would stand. */
export function BlocksEditor(props: BlocksEditorProps) {
  const { docId, blocks: given, onOps, changeSets, readOnly, label, compact = false, sessionId, placeholder } = props;
  const t = useT(textWords);
  const locale = useLocale();
  const narrow = useNarrow();
  const keysId = useId();
  const [core] = useState(() => new EditorCore(given));
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const blocks = useSyncExternalStore(core.subscribe, core.getBlocks);
  const tools = useSyncExternalStore(core.subscribeTools, core.getTools);
  const [said, setSaid] = useState("");
  const [pointing, setPointing] = useState(false);
  const [within, setWithin] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  core.onOps = onOps;

  useLayoutEffect(() => {
    if (given !== core.blocks) core.adopt(given);
  }, [core, given]);
  // After the blocks are drawn, whoever changed them.
  useLayoutEffect(() => { if (core.wantSel) core.restoreSel(); }, [core, blocks]);

  useEffect(() => {
    const el = root.current;
    if (!el || readOnly) return;
    core.root = el;
    core.drawNow = flushSync;
    const back = (act: (id: string) => Promise<unknown>) => () => { core.flush(); void act(docId).catch(() => undefined); };
    const off = attachInput(el, core, {
      undo: back(actions.undo), redo: back(actions.redo),
      toBar: () => bar.current?.querySelector("button")?.focus(),
    });
    const follow = () => core.follow();
    const hide = () => core.flush();
    document.addEventListener("selectionchange", follow);
    window.addEventListener("pagehide", hide);
    return () => {
      off();
      document.removeEventListener("selectionchange", follow);
      window.removeEventListener("pagehide", hide);
      core.flush();
      core.root = null;
    };
  }, [core, docId, readOnly]);

  useSelectionOutside(core, docId, tools, within);
  useReveal(root, docId);

  const acts = useActs(core, root, docId, setSaid, setGone);
  const live = useMemo(() => changeSets.map((set) => (set.changes.some((c) => gone.has(c.id)) ? { ...set, changes: set.changes.filter((c) => !gone.has(c.id)) } : set)), [changeSets, gone]);
  const items = useMemo(() => layOut(blocks, live), [blocks, live]);
  const held = useHeld(core, items, tools.blockIds, within);
  const numbers = useMemo(() => numbering(items), [items]);
  const lang = languageOf(blocks, locale);
  const blank = blocks.length === 1 && items.length === 1 && isText(blocks[0]) && lengthOf(blocks[0]) === 0;

  const ask = (text: string, now: boolean) => {
    core.flush();
    const selection = { docId, blockIds: tools.blockIds, text: tools.words };
    setSelection(selection);
    if (now && sessionId) void actions.send(sessionId, { text, selection, docId }).catch(() => undefined);
    else tell("compose", { text, focus: true });
    if (narrow) tell("side", "chat");
  };

  const left = (to: Node | null) => {
    // The menu of the bar is drawn elsewhere on the page: it is still the bar.
    if (!root.current?.contains(to) && !bar.current?.contains(to) && !(to instanceof Element && to.closest('[role="menu"]'))) setWithin(false);
  };

  return (
    <div ref={host} className={`cv-blocks${compact ? " cv-blocks-compact" : ""}`}>
      <div
        ref={root}
        className="cv-text"
        lang={lang}
        role={readOnly ? "document" : "textbox"}
        aria-multiline={readOnly ? undefined : true}
        aria-label={label}
        aria-describedby={readOnly ? undefined : keysId}
        contentEditable={!readOnly}
        suppressContentEditableWarning
        spellCheck
        tabIndex={0}
        onPointerDown={() => { setPointing(true); window.addEventListener("pointerup", () => setPointing(false), { once: true }); window.addEventListener("pointercancel", () => setPointing(false), { once: true }); }}
        onFocus={() => setWithin(true)}
        onBlur={(event) => { core.flush(); left(event.relatedTarget); }}
      >
        {items.map((item) => {
          const { block } = item;
          const proposal = item.proposal;
          const move = proposal?.change.op.op === "move_block" ? proposal.change.op.afterId : null;
          return (
            <BlockView
              key={block.id}
              docId={docId} block={block} kind={item.kind} n={numbers.get(block.id)}
              lang={blockLanguage(block, lang)} holder={blank ? (placeholder ?? t("placeholder")) : undefined}
              proposal={proposal} stale={item.kind === "block" ? item.stale : undefined} held={held === block.id}
              after={move ? firstWords(blocks[indexOf(blocks, move)]) : undefined}
              readOnly={readOnly} canSettle={!readOnly} acts={acts}
            />
          );
        })}
      </div>
      {readOnly ? null : (
        // Under the last block: a press there goes on writing, even after a table.
        <div className="cv-after" onMouseDown={(event) => { event.preventDefault(); acts.leave(blocks[blocks.length - 1].id, 1); }} />
      )}
      <p id={keysId} className="unseen">{t("keys")}</p>
      <p className="unseen" role="status">{said}</p>
      {!readOnly && !tools.collapsed && !pointing && tools.words.trim() && within ? (
        <SelectionBar core={core} tools={tools} host={host} bar={bar} onLeave={left}
          acts={{ ask: () => ask("", false), shorten: () => ask(t("shortenAsk"), true), clearer: () => ask(t("clearerAsk"), true) }} />
      ) : null}
      {readOnly ? null : <Rail core={core} tools={tools} />}
    </div>
  );
}

function useActs(core: EditorCore, root: React.RefObject<HTMLElement | null>, docId: string, say: (text: string) => void, setGone: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>): BlockActs {
  const t = useT(textWords);
  const words = useRef(t);
  words.current = t;
  return useMemo<BlockActs>(() => {
    const leave = (blockId: string, by: 1 | -1) => {
      const { blocks } = core;
      const i = indexOf(blocks, blockId);
      const next = blocks[i + by];
      if (isText(blocks[i]) && by > 0) return core.commit({ blocks, sel: caret(blockId, lengthOf(blocks[i])) });
      if (isText(next)) return core.commit({ blocks, sel: caret(next.id, by > 0 ? 0 : lengthOf(next)) });
      if (next && root.current && enter(root.current, next.id, by)) return;
      const line = emptyParagraph();
      const at = by > 0 ? i + 1 : i;
      core.commit({ blocks: [...blocks.slice(0, at), line, ...blocks.slice(at)], sel: caret(line.id, 0) }, { step: true });
    };
    const drop = (proposal: Proposal) => setGone((was) => new Set(was).add(proposal.change.id));
    return {
      core,
      leave,
      remove: (blockId) => {
        const { blocks } = core;
        const i = indexOf(blocks, blockId);
        const rest = blocks.filter((b) => b.id !== blockId);
        const next = rest.length ? rest : [emptyParagraph()];
        const near = next[Math.max(0, i - 1)];
        core.commit({ blocks: next, sel: isText(near) ? caret(near.id, lengthOf(near)) : null }, { step: true });
      },
      settle: (proposal, yes) => {
        core.flush();
        const all = [...(root.current?.querySelectorAll<HTMLElement>('[data-testid="accept"]') ?? [])];
        const at = all.findIndex((el) => el.closest(".cv-change")?.contains(document.activeElement));
        const { id } = proposal.change;
        actions.settle(docId, proposal.setId, yes ? { accept: [id] } : { reject: [id] }).then(() => {
          say(words.current(yes ? "accepted" : "rejected"));
          if (at < 0) return;
          // The next one to decide takes the focus of the one that left.
          requestAnimationFrame(() => {
            const left = [...(root.current?.querySelectorAll<HTMLElement>('[data-testid="accept"]') ?? [])];
            (left[at] ?? left[left.length - 1] ?? root.current)?.focus({ preventScroll: left.length === 0 });
          });
        }, () => undefined);
      },
      dismiss: (proposal) => {
        drop(proposal);
        void actions.settle(docId, proposal.setId, { reject: [proposal.change.id] }).catch(() => undefined);
      },
    };
  }, [core, root, docId, say, setGone]);
}

/** The composer knows what is selected; the words stay lit while it is written in. */
function useSelectionOutside(core: EditorCore, docId: string, tools: ReturnType<EditorCore["getTools"]>, within: boolean): void {
  const chosen = useSelection();
  const mine = chosen?.docId === docId;
  useEffect(() => {
    if (!within) return;
    const timer = window.setTimeout(() => setSelection(tools.words.trim() ? { docId, blockIds: tools.blockIds, text: tools.words } : null), 120);
    return () => window.clearTimeout(timer);
  }, [docId, tools, within]);
  useEffect(() => () => setSelection(null), [docId]);
  useEffect(() => {
    const lights = (window as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const Light = (window as unknown as { Highlight?: new (range: Range) => unknown }).Highlight;
    if (!lights || !Light || within || !mine || !core.sel || !core.root || !tools.words) return;
    const range = core.range();
    if (!range) return;
    lights.set(HELD, new Light(range));
    return () => void lights.delete(HELD);
  }, [core, within, mine, tools]);
}

/** A proposal that comes on the very block being written waits under it until the caret goes elsewhere. */
function useHeld(core: EditorCore, items: Item[], here: string[], within: boolean): string | null {
  const seen = useRef(new Set<string>());
  const held = useRef<string | null>(null);
  const active = within && core.sel ? core.sel.focus.blockId : null;
  for (const item of items) {
    const id = item.proposal?.change.id;
    if (!id || seen.current.has(id)) continue;
    seen.current.add(id);
    if (item.kind === "block" && item.block.id === active) held.current = active;
  }
  if (held.current && (!within || !here.includes(held.current))) held.current = null;
  return held.current;
}

function useReveal(root: React.RefObject<HTMLElement | null>, docId: string): void {
  useEffect(() => hear("reveal", (to) => {
    if (to.docId !== docId || !to.blockId) return;
    const id = quoted(to.blockId);
    const el = root.current?.querySelector<HTMLElement>(`[data-bid=${id}],[data-pid=${id}]`);
    if (!el) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    el.classList.remove("cv-pulse");
    void el.offsetWidth;
    el.classList.add("cv-pulse");
    window.setTimeout(() => el.classList.remove("cv-pulse"), 1800);
  }), [root, docId]);
}

/** The number of each item: a list goes on through its deeper levels and starts again after other words. */
function numbering(items: Item[]): Map<string, number> {
  const out = new Map<string, number>();
  let levels: number[] = [];
  for (const { block } of items) {
    if (block.type !== "list_item") { levels = []; continue; }
    levels.length = Math.min(levels.length, block.indent + 1);
    while (levels.length < block.indent + 1) levels.push(0);
    if (block.ordered) out.set(block.id, (levels[block.indent] += 1));
    else levels[block.indent] = 0;
  }
  return out;
}
