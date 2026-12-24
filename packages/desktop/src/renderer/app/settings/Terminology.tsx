import { useEffect, useRef, useState } from "react";
import { newId, type Settings } from "@cocoon/shared";
import { actions } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Button, Field, IconButton, toast } from "@cocoon/kit";

type Term = Settings["terminology"][number];
type TermRow = Term & { id: string };

const toRows = (terms: Term[]): TermRow[] => terms.map((term) => ({ ...term, id: newId("t") }));
const clean = (rows: Term[]): Term[] =>
  rows.map(({ use, insteadOf }) => ({ use: use.trim(), insteadOf: insteadOf.trim() })).filter((row) => row.use && row.insteadOf);
const same = (a: Term, b: Term) => a.insteadOf.trim().toLowerCase() === b.insteadOf.trim().toLowerCase();

/** Lines still half written stay here; only whole ones are saved. */
export function Terminology({ terms, onSave }: { terms: Term[]; onSave: (values: Partial<Settings>) => Promise<boolean> }) {
  const t = useT(settingsWords);
  const [rows, setRows] = useState(() => toRows(terms));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [fresh, setFresh] = useState<string | null>(null);
  const known = useRef(JSON.stringify(terms));
  const box = useRef<HTMLDivElement>(null);
  const stored = JSON.stringify(terms);

  // Changed from elsewhere (a reset, another window): show what is stored.
  useEffect(() => {
    if (stored === known.current) return;
    known.current = stored;
    setRows(toRows(JSON.parse(stored) as Term[]));
  }, [stored]);

  const twice = (row: TermRow) => row.insteadOf.trim() !== "" && rows.find((other) => same(other, row))?.id !== row.id;

  const commit = (next: TermRow[]) => {
    const whole = clean(next.filter((row, at) => next.findIndex((other) => same(other, row)) === at));
    const text = JSON.stringify(whole);
    if (text === known.current) return;
    known.current = text;
    void onSave({ terminology: whole });
  };

  const edit = (id: string, values: Partial<Term>) => setRows((all) => all.map((row) => (row.id === id ? { ...row, ...values } : row)));

  const leave = (id: string) => {
    setTouched((all) => new Set(all).add(id));
    commit(rows);
  };

  const add = () => {
    const row = { id: newId("t"), use: "", insteadOf: "" };
    setRows((all) => [...all, row]);
    setFresh(row.id);
  };

  const remove = (row: TermRow) => {
    const next = rows.filter((other) => other.id !== row.id);
    const before = clean(rows);
    setRows(next);
    commit(next);
    box.current?.querySelector<HTMLButtonElement>(".st-term-add")?.focus();
    if (row.use.trim() && row.insteadOf.trim()) {
      toast({
        text: t("wordRemoved", { word: row.use }),
        act: { label: t("undo"), onPress: () => void actions.patchSettings({ terminology: before }).catch(() => undefined) },
      });
    }
  };

  return (
    <div ref={box} className="st-terms">
      {rows.length > 0 ? (
        <ul>
          {rows.map((row, at) => {
            const half = touched.has(row.id) && Boolean(row.use.trim()) !== Boolean(row.insteadOf.trim());
            return (
              <li
                key={row.id}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) leave(row.id);
                }}
              >
                <Field
                  label={t("use")} bare={at > 0} value={row.use} placeholder={t("useExample")} autoFocus={row.id === fresh}
                  onChange={(use) => edit(row.id, { use })} onEnter={() => leave(row.id)}
                />
                <Field
                  label={t("insteadOf")} bare={at > 0} value={row.insteadOf} placeholder={t("insteadExample")}
                  wrong={twice(row) ? t("wordTwice") : half ? t("wordHalf") : undefined}
                  onChange={(insteadOf) => edit(row.id, { insteadOf })} onEnter={() => leave(row.id)}
                />
                <IconButton
                  icon="delete"
                  className={at === 0 ? "st-under-label" : undefined}
                  label={row.use ? t("removeWord", { word: row.use }) : t("removeLine")}
                  onPress={() => remove(row)}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
      <Button className="st-term-add" onPress={add}>{t("addWord")}</Button>
    </div>
  );
}
