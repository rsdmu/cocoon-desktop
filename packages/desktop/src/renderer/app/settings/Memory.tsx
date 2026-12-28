import { useEffect, useRef, useState } from "react";
import type { MemoryLine, Settings } from "@cocoon/shared";
import { Button, Choice, Field, IconButton, Skeleton, toast } from "@cocoon/kit";
import { client, useLocale, useStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { dayOf, useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { hrefOf, memorySought } from "../areas.js";
import { Line, Section } from "./Section.js";
import { useLoaded } from "./loading.js";
import { useAttempt, useSaver } from "./saving.js";

/** When it was said and where; the conversation is a press away while it is there. */
function Said({ line }: { line: MemoryLine }) {
  const t = useT(settingsWords);
  const locale = useLocale();
  const there = useStore((s) => Boolean(s.app?.sessions.some((one) => one.id === line.session?.id)));
  const { session, replacedAt } = line;
  return (
    <>
      {dayOf(locale, line.createdAt)}
      {replacedAt ? ` · ${t("memoryReplaced", { day: dayOf(locale, replacedAt) })}` : null}
      {session && !replacedAt ? <> · {there ? <a href={hrefOf({ page: "session", sessionId: session.id })}>{session.title}</a> : session.title}</> : null}
    </>
  );
}

interface OneProps { line: MemoryLine; sought: boolean; onChanged: (line: MemoryLine) => void; onDeleted: () => void }

/** One thing remembered: read, written again in its place, or deleted after a second press elsewhere. */
function One({ line, sought, onChanged, onDeleted }: OneProps) {
  const t = useT(settingsWords);
  const locale = useLocale();
  const attempt = useAttempt();
  const [doing, setDoing] = useState<"read" | "write" | "ask">("read");
  const [text, setText] = useState(line.text);
  const [wrong, setWrong] = useState<string>();
  const [busy, setBusy] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const wasDoing = useRef(doing);

  useEffect(() => {
    if (sought) place.current?.scrollIntoView({ block: "center" });
  }, [sought]);
  // The control that was pressed is gone: the focus stays in the line.
  useEffect(() => {
    if (wasDoing.current !== doing && doing !== "write") place.current?.querySelector("button")?.focus();
    wasDoing.current = doing;
  }, [doing]);

  const leave = () => {
    setText(line.text);
    setWrong(undefined);
    setDoing("read");
  };
  const save = async () => {
    const next = text.trim();
    if (busy) return;
    if (!next || next === line.text) return leave();
    setBusy(true);
    try {
      onChanged(await client().changeMemory(line.id, next));
      setWrong(undefined);
      setDoing("read");
    } catch (error) {
      setWrong(error instanceof ClientError ? error.words[locale] : t("failedLine"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    const done = await attempt(() => client().deleteMemory(line.id).then(() => true));
    setBusy(false);
    if (done) onDeleted();
  };

  return (
    <div ref={place} className="st-memory" data-old={line.replacedAt ? true : undefined} data-sought={sought || undefined} onKeyDown={(event) => {
      if (event.key !== "Escape" || doing === "read") return;
      event.stopPropagation();
      leave();
    }}>
      {doing === "write" ? (
        <div className="st-line">
          <Field bare autoFocus label={t("memoryText")} value={text} wrong={wrong} onChange={setText} onEnter={() => void save()} />
          <div className="st-line-control">
            <Button kind="solid" busy={busy} onPress={() => void save()}>{t("save")}</Button>
            <Button kind="plain" onPress={leave}>{t("cancel")}</Button>
          </div>
        </div>
      ) : (
        <Line name={line.text} line={<Said line={line} />}>
          {doing === "ask" ? (
            <>
              <Button kind="plain" onPress={leave}>{t("cancel")}</Button>
              <Button kind="danger" busy={busy} onPress={() => void remove()}>{t("delete")}</Button>
            </>
          ) : (
            <>
              {line.replacedAt ? null : <IconButton icon="edit" label={t("memoryEdit", { text: line.text })} onPress={() => setDoing("write")} />}
              <IconButton icon="delete" label={t("memoryDelete", { text: line.text })} onPress={() => setDoing("ask")} />
            </>
          )}
        </Line>
      )}
    </div>
  );
}

/** What Cocoon remembers from one conversation to the next: all of it, to read, to correct and to delete. */
export function Memory({ settings }: { settings: Settings }) {
  const t = useT(settingsWords);
  const saver = useSaver();
  const attempt = useAttempt();
  const [loaded, { again, put }] = useLoaded(() => client().memory());
  const [deleting, setDeleting] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const [sought] = useState(memorySought);
  const lines = loaded.state === "ready" ? loaded.value : [];

  const removed = (id: string) => {
    put(lines.filter((one) => one.id !== id));
    toast({ text: t("deleted"), tone: "success" });
    page.current?.querySelector<HTMLElement>("[role=switch]")?.focus();
  };
  const removeAll = async () => {
    setDeleting(true);
    const done = await attempt(() => client().deleteAllMemory().then(() => true));
    setDeleting(false);
    if (!done) return;
    put([]);
    toast({ text: t("deleted"), tone: "success" });
  };

  return (
    <Section title={t("memoryTitle")} saver={saver}>
      <div ref={page} className="st-lines">
        <Choice as="switch" className="st-switch" label={t("memoryUse")} hint={t("memoryUseLine")} checked={settings.useMemory} onChange={(useMemory) => void saver.save({ useMemory })} />
        {settings.useMemory ? (
          <Choice as="switch" className="st-switch" label={t("memoryPhone")} hint={t("memoryPhoneLine")} checked={settings.memoryOnPhone} onChange={(memoryOnPhone) => void saver.save({ memoryOnPhone })} />
        ) : null}
        {loaded.state === "wait" ? <Skeleton lines={3} label={t("waiting")} /> : null}
        {loaded.state === "failed" ? <Line name={t("memoryFailed")}><Button onPress={again}>{t("retry")}</Button></Line> : null}
        {lines.map((line) => (
          <One
            key={line.id} line={line} sought={sought.includes(line.id)} onDeleted={() => removed(line.id)}
            onChanged={(next) => put(lines.map((one) => (one.id === next.id ? next : one)))}
          />
        ))}
        {loaded.state === "ready" && !lines.length && settings.useMemory ? <p className="st-second">{t("memoryNone")}</p> : null}
        {lines.length ? (
          <Line name={t("memoryDeleteAll")} line={t("memoryDeleteAllLine")}>
            <Button kind="danger" busy={deleting} hold={{ how: t("holdHow"), again: t("holdAgain") }} onPress={() => void removeAll()}>{t("delete")}</Button>
          </Line>
        ) : null}
      </div>
    </Section>
  );
}
