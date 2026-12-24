import { useEffect, useState, type ReactNode } from "react";
import { newId } from "@cocoon/shared";
import { actions, setSelection, useStore } from "../../client/store.js";
import { Toasts } from "@cocoon/kit";
import { Composer } from "../../app/chat/Composer.js";
import { changeDraft, draftKey } from "../../app/chat/composer/drafts.js";

function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "var(--ct-space-2)" }}>
      <h2 style={{ margin: 0, fontSize: "var(--ct-text-s)", fontWeight: 500, color: "var(--ct-ink-2)" }}>{name}</h2>
      {children}
    </section>
  );
}

/** The composer in its states: a first message, one with all that goes with it, a failure, the narrow pane of Word. */
export default function ComposerArea() {
  const sessions = useStore((s) => s.app?.sessions);
  const [ids] = useState(() => (sessions ?? []).filter((one) => !one.running).map((one) => one.id));
  const withWork = (sessions ?? []).find((one) => one.activeDocId && ids.includes(one.id));
  const failed = ids.find((id) => id !== withWork?.id) ?? "failed";

  useEffect(() => {
    if (withWork) {
      void actions.openSession(withWork.id);
      setSelection({ docId: withWork.activeDocId!, text: "The second paragraph of the letter, about the delays of the delivery" });
      changeDraft(draftKey(withWork.id), () => ({
        text: "Make this shorter, and keep the dates.",
        items: [
          { key: newId("a"), name: "Budget 2026.xlsx", attachment: { kind: "file", path: "/tmp/Budget 2026.xlsx", name: "Budget 2026.xlsx" } },
          { key: newId("a"), name: "Contracts", attachment: { kind: "folder", path: "/tmp/Contracts", name: "Contracts" } },
          { key: newId("a"), name: "Scan of the lease.pdf", part: 0.45 },
        ],
      }));
    }
    changeDraft(draftKey(failed), () => ({
      text: "word ".repeat(1601),
      items: [{ key: newId("a"), name: "Film.mov", error: { en: "this kind of file is not supported.", fr: "ce genre de fichier n’est pas pris en charge." }, file: new File(["x"], "Film.mov") }],
    }));
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "var(--ct-space-8)", maxWidth: 640, margin: "0 auto", padding: "var(--ct-gut)", paddingTop: 280 }}>
      <Case name="alone"><Composer sessionId={null} place="alone" onSent={() => undefined} /></Case>
      {withWork && <Case name="beside"><div style={{ maxWidth: 400 }}><Composer sessionId={withWork.id} place="beside" /></div></Case>}
      <Case name="word"><div style={{ maxWidth: 320 }}><Composer sessionId={failed} place="word" /></div></Case>
      <Toasts />
    </main>
  );
}
