import { useEffect, useState } from "react";
import type { ChatMessage } from "@cocoon/shared";
import { Button, Segment, Toasts } from "@cocoon/kit";
import { client, useSettings } from "../../client/store.js";
import { stateCell, update } from "../../client/state.js";
import { putDetail, putMessage } from "../../client/reduce.js";
import { Chat } from "../../app/chat/Chat.js";
import { CASES, WORDS, sampleSession, type Case } from "../samples/chat.js";

const SESSION = (name: Case) => `sample-${name}`;

/** The conversation in each of its states, with real parts and invented words. `&case=long` opens one. */
export default function ChatArea() {
  const { locale } = useSettings();
  const query = new URLSearchParams(location.search);
  const [name, setName] = useState<Case>((query.get("case") as Case) || "answers");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // The mock does not know these: reading one again gives what is held.
    client().session = async (id) => stateCell.get().details[id];
    for (const one of CASES) update((state) => putDetail(state, sampleSession(one, SESSION(one), locale)));
    setReady(true);
  }, [locale]);

  // Words that come, as the gateway sends them.
  const write = () => {
    const words = WORDS[locale].split(/(?<=\s)/);
    const base: ChatMessage = {
      id: `live-${Date.now()}`, sessionId: SESSION(name), role: "assistant", text: "", createdAt: new Date().toISOString(),
      status: "streaming", steps: [], citations: [], attachments: [],
    };
    let at = 0;
    const timer = window.setInterval(() => {
      at += 1;
      const ended = at > words.length;
      if (ended) window.clearInterval(timer);
      update((state) => putMessage(state, { ...base, text: words.slice(0, at).join(""), status: ended ? "done" : "streaming" }));
    }, 40);
  };

  const shown = ready && stateCell.get().details[SESSION(name)];
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: "var(--ct-canvas)" }}>
      <div style={{ display: "flex", gap: "var(--ct-space-2)", padding: "var(--ct-gut)", overflowX: "auto" }}>
        <Segment label="State" items={CASES.map((id) => ({ id, label: id }))} value={name} onChange={(id) => setName(id as Case)} />
        <Button onPress={write}>Write</Button>
      </div>
      <div style={{ flex: 1, minHeight: 0, alignSelf: "flex-end", width: "min(420px, 100% - 2 * var(--ct-gut))", margin: "0 var(--ct-gut) var(--ct-gut)", overflow: "hidden", borderRadius: "var(--ct-radius-l)", background: "var(--ct-surface)", boxShadow: "var(--ct-shadow-float)" }}>
        {shown && <Chat key={name} sessionId={SESSION(name)} place={query.get("place") === "alone" ? "alone" : "foot"} />}
      </div>
      <Toasts />
    </div>
  );
}
