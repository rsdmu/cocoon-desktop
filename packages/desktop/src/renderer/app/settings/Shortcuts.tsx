import { useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, type Settings } from "@cocoon/shared";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Button, IconButton, Notice, showKeys } from "@cocoon/kit";
import { keysOf, refusalOf, takenBy } from "./keys.js";
import { Section } from "./Section.js";
import { useSaver } from "./saving.js";

const ACTS = ["send", "newSession", "open", "save", "undo", "redo", "acceptChange", "rejectChange", "focusChat", "focusCanvas", "search"] as const;
type Act = (typeof ACTS)[number];
interface Problem { id: Act; keys: string; kind: "alone" | "reserved" | "taken"; other?: string }

const isAct = (id: string): id is Act => (ACTS as readonly string[]).includes(id);

export function Shortcuts({ settings }: { settings: Settings }) {
  const t = useT(settingsWords);
  const saver = useSaver();
  const [listening, setListening] = useState<Act | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const present = { ...DEFAULT_SETTINGS.shortcuts, ...settings.shortcuts };
  const nameOf = (id: string) => (isAct(id) ? t(`sc_${id}`) : id);

  const start = (id: Act) => {
    setProblem(null);
    setListening(id);
    list.current?.querySelector<HTMLButtonElement>(`[data-act="${id}"] button`)?.focus();
  };

  const propose = (id: Act, keys: string) => {
    setListening(null);
    const refusal = refusalOf(id, keys);
    if (refusal) return setProblem({ id, keys, kind: refusal });
    const other = takenBy(present, id, keys);
    if (other) return setProblem({ id, keys, kind: "taken", other });
    setProblem(null);
    if (keys !== present[id]) void saver.save({ shortcuts: { ...present, [id]: keys } });
  };

  const swap = ({ id, keys, other }: Problem) => {
    setProblem(null);
    if (other) void saver.save({ shortcuts: { ...present, [id]: keys, [other]: present[id] } });
    list.current?.querySelector<HTMLButtonElement>(`[data-act="${id}"] button`)?.focus();
  };

  // While it listens, the page's own shortcuts must not act: the press is taken before them.
  const proposeNow = useRef(propose);
  proposeNow.current = propose;
  useEffect(() => {
    if (!listening) return;
    const hear = (event: KeyboardEvent) => {
      if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setListening(null);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.key === "Escape") return setListening(null);
      const keys = keysOf(event);
      if (keys) proposeNow.current(listening, keys);
    };
    // Letting Space go would press the button again.
    const release = (event: KeyboardEvent) => event.preventDefault();
    window.addEventListener("keydown", hear, true);
    window.addEventListener("keyup", release, true);
    return () => {
      window.removeEventListener("keydown", hear, true);
      window.removeEventListener("keyup", release, true);
    };
  }, [listening]);

  const told = (it: Problem) => {
    const keys = showKeys(it.keys);
    if (it.kind === "taken") return t("keyTaken", { keys, name: nameOf(it.other ?? "") });
    if (it.kind === "reserved") return t("keyReserved", { keys });
    return t("keyAlone", { keys: `${showKeys("Mod")} / ${showKeys("Alt")}` });
  };

  return (
    <Section title={t("shortcuts")} saver={saver}>
        <ul ref={list} className="st-keys" aria-label={t("shortcuts")}>
          {ACTS.map((id) => {
            const heard = listening === id;
            const issue = problem?.id === id ? problem : null;
            const canSwap = issue?.other !== undefined && refusalOf(issue.other, present[id]) === null;
            return (
              <li key={id} data-act={id}>
                <div className="st-key">
                  <span className="st-key-name">{t(`sc_${id}`)}</span>
                  {present[id] !== DEFAULT_SETTINGS.shortcuts[id] && !heard ? (
                    <IconButton
                      icon="undo"
                      label={t("resetOne", { name: t(`sc_${id}`) })}
                      onPress={() => propose(id, DEFAULT_SETTINGS.shortcuts[id])}
                    />
                  ) : null}
                  <button
                    type="button"
                    className={heard ? "st-key-set is-heard" : "st-key-set"}
                    aria-label={heard ? t("pressKeys") : t("changeKeys", { name: t(`sc_${id}`), keys: showKeys(present[id]) })}
                    aria-pressed={heard}
                    onClick={() => (heard ? setListening(null) : start(id))}
                    onBlur={() => setListening((now) => (now === id ? null : now))}
                  >
                    {heard ? t("pressKeys") : showKeys(present[id])}
                  </button>
                </div>
                <div role="status">
                  {heard ? <p className="st-key-hint">{t("escToStop")}</p> : null}
                  {issue ? (
                    <Notice
                      tone="warning"
                      acts={
                        <>
                          {canSwap ? <Button onPress={() => swap(issue)}>{t("swap")}</Button> : null}
                          <Button kind="plain" onPress={() => start(id)}>{t("otherKeys")}</Button>
                        </>
                      }
                      onClose={() => setProblem(null)}
                      closeLabel={t("close")}
                    >
                      {told(issue)}
                    </Notice>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
    </Section>
  );
}
