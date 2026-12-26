import { useEffect, useRef, useState } from "react";
import { diffWords, runsText, type Block, type Change, type ChangeSet, type DocOp, type DocSummary } from "@cocoon/shared";
import { Button, Icon, IconButton, toast } from "@cocoon/kit";
import { wordsOfChange } from "../app/canvas/work.js";
import { useRest } from "../app/canvas/sight.js";
import { toastError } from "../client/say.js";
import { actions, client, useLocale } from "../client/store.js";
import { useT } from "../i18n/index.js";
import { problemWords, wordWords } from "../i18n/word.js";
import type { Link } from "./link.js";
import { useLinkState } from "./useLinkState.js";

export interface Waiting { set: ChangeSet; change: Change }

/** Where a change stands: the paragraph itself, or the one it comes after. */
export const isAt = ({ op }: Change, blockId: string): boolean =>
  ("blockId" in op && op.blockId === blockId) || (op.op === "insert_block" && op.afterId === blockId);

function Diff({ before, after }: { before: string; after: string }) {
  const t = useT(wordWords);
  if (before === after) return <p className="wd-quiet">{t("look")}</p>;
  return (
    <>
      <p className="wd-diff" aria-hidden="true">
        {diffWords(before, after).map((part, i) =>
          part.kind === "same" ? <span key={i}>{part.text}</span> : part.kind === "removed" ? <del key={i}>{part.text}</del> : <ins key={i}>{part.text}</ins>,
        )}
      </p>
      {/* Mixed words are hard to follow by ear: the two versions, one after the other. */}
      <p className="wd-read">
        {before && `${t("before")} ${before} `}
        {after && `${t("after")} ${after}`}
      </p>
    </>
  );
}

const OP_WORDS: Partial<Record<DocOp["op"], "replaceOp" | "insertOp" | "deleteOp" | "moveOp" | "titleOp">> = {
  replace_block: "replaceOp",
  set_table_cells: "replaceOp",
  insert_block: "insertOp",
  delete_block: "deleteOp",
  move_block: "moveOp",
  set_title: "titleOp",
};

/** One change at a time: the one of the paragraph where the person is. The arrows go to the others, in Word too. */
export function ChangeDock({ link, waiting, shown, onShow }: { link: Link; waiting: Waiting[]; shown: Waiting; onShow: (id: string) => void }) {
  const t = useT(wordWords);
  const locale = useLocale();
  const { problems, writing } = useLinkState(link);
  const title = useRef<HTMLHeadingElement>(null);
  const acted = useRef(false);
  const running = useRef(false);
  const { rest, resting } = useRest();
  const { set, change } = shown;
  const at = waiting.indexOf(shown);
  const problem = problems[change.id];
  const words = wordsOfChange(change);

  // The buttons pressed belong to the next change now: its name takes the focus.
  useEffect(() => {
    if (acted.current) title.current?.focus();
    acted.current = false;
  }, [change.id]);

  const goTo = (one: Change) => {
    link.goTo(one).then((found) => found || toast({ text: t("goToLost"), tone: "warning" }), toastError);
  };
  const step = (by: number) => {
    const next = waiting[(at + by + waiting.length) % waiting.length];
    onShow(next.change.id);
    goTo(next.change);
  };
  const settle = (choice: "accept" | "reject") => {
    if (running.current || resting()) return;
    acted.current = true;
    running.current = true;
    // The reason of a refusal by Word stands under the change; the store says the others.
    actions.settle(set.docId, set.id, { [choice]: [change.id] }).catch(() => {
      acted.current = false;
    }).finally(() => {
      rest();
      running.current = false;
    });
  };
  return (
    <section className="wd-dock" aria-labelledby="wd-change">
      <header className="wd-dock-head">
        <h2 id="wd-change" ref={title} tabIndex={-1}>{t(OP_WORDS[change.op.op] ?? "otherOp")}</h2>
        <IconButton icon="eye" label={t("goTo")} onPress={() => goTo(change)} />
        {waiting.length > 1 && (
          <>
            <IconButton icon="chevron-up" label={t("previous")} onPress={() => step(-1)} />
            <span className="wd-count">{at + 1} / {waiting.length}</span>
            <IconButton icon="chevron-down" label={t("next")} onPress={() => step(1)} />
          </>
        )}
      </header>
      <div className="wd-dock-body" tabIndex={0} role="group" aria-labelledby="wd-change">
        {words.label && <p className="wd-quiet">{words.label}</p>}
        {/* A move says where it goes: the paragraph above, then the one that moves. */}
        {change.op.op === "move_block" ? <p className="wd-diff">{change.after}</p> : <Diff before={words.before} after={words.after} />}
        {change.reason && <p className="wd-quiet">{change.reason}</p>}
      </div>
      {problem && <p className="wd-problem" role="alert"><Icon name="warning" /><span>{problemWords[problem][locale]}</span></p>}
      <div className="wd-acts">
        <Button onPress={() => settle("reject")}>{t("reject")}</Button>
        <Button kind="solid" busy={writing === change.id} onPress={() => settle("accept")}>{t("accept")}</Button>
      </div>
    </section>
  );
}

/** Words Word can take: the paragraphs of a text, or the body of an email. */
async function blocksOf(docId: string): Promise<Block[]> {
  const { content } = await client().doc(docId);
  return content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : [];
}

/** A document an answer made, opened from the conversation: into Word, or in the window of Cocoon. */
export function MadeDock({ link, doc, onClose }: { link: Link; doc: DocSummary; onClose: () => void }) {
  const t = useT(wordWords);
  const { sessionId } = useLinkState(link);
  const [busy, setBusy] = useState<"insert" | "open" | null>(null);
  const insert = async () => {
    setBusy("insert");
    try {
      const blocks = (await blocksOf(doc.id)).filter((block) => block.type === "table" || block.type === "image" || runsText(block.runs).trim());
      if ((await link.insert(blocks)) === 0) throw new Error("nothing inserted");
      toast({ text: t("inserted"), tone: "success" });
      onClose();
    } catch {
      toast({ text: t("insertFailed"), tone: "danger" });
      setBusy(null);
    }
  };
  const open = async () => {
    if (!sessionId) return;
    setBusy("open");
    try {
      await client().patchSession(sessionId, { activeDocId: doc.id });
      toast({ text: t("opened") });
      onClose();
    } catch {
      toast({ text: t("openFailed"), tone: "danger" });
      setBusy(null);
    }
  };
  const insertable = doc.kind === "text" || doc.kind === "email";
  return (
    <section className="wd-dock" aria-labelledby="wd-made">
      <header className="wd-dock-head">
        <h2 id="wd-made">{doc.title}</h2>
        <IconButton icon="close" label={t("close")} onPress={onClose} />
      </header>
      <div className="wd-acts">
        <Button busy={busy === "open"} onPress={() => void open()}>{t("open")}</Button>
        {insertable && <Button kind="solid" busy={busy === "insert"} onPress={() => void insert()}>{t("insert")}</Button>}
      </div>
    </section>
  );
}
