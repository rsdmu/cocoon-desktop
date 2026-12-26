import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { FieldBox, FormField } from "@cocoon/shared";
import { Icon, isComposing } from "@cocoon/kit";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { choose } from "../chosen.js";
import { CellWords } from "../text/StaticBlock.js";
import { isOpen } from "../work.js";
import type { PageBox } from "./PdfView.js";
import type { Comes, Form } from "./useForm.js";

interface Props { page: number; box: PageBox; scale: number; form: Form; readOnly: boolean }

const share = (part: number) => `${part * 100}%`;
const placeAt = ([left, top, width, height]: FieldBox): CSSProperties => ({ left: share(left), top: share(top), width: share(width), height: share(height) });

/** The size of the letters in points: that of a letter one writes, less where the field is lower. */
const LETTER = 11;
const sizeIn = (field: FormField, box: PageBox, scale: number) => Math.min(LETTER * scale, field.lines ? Infinity : field.box[3] * box.height * 0.72);

/** The fields of one page, each a real one, over its picture. */
export function Fields({ page, box, scale, form, readOnly }: Props) {
  const t = useT(sourceWords);
  const layer = useRef<HTMLDivElement>(null);
  /** An answer that comes in the field being written in waits until the person leaves it. */
  const [writing, setWriting] = useState<string | null>(null);
  const { fields, comes, wanted, onWanted } = form;
  // Those the file keeps closed are seen in its picture.
  const here = useMemo(() => fields.filter((field) => field.page === page && isOpen(field)), [fields, page]);

  useEffect(() => {
    if (!wanted || !here.some((field) => field.id === wanted)) return;
    const place = [...(layer.current?.querySelectorAll<HTMLElement>("[data-field]") ?? [])].find((one) => one.dataset.field === wanted);
    const one = place?.matches("input, textarea, select, [tabindex]") ? place : place?.querySelector<HTMLElement>("input:checked, [tabindex]") ?? place?.querySelector<HTMLElement>("input");
    one?.focus({ preventScroll: true });
    if (one instanceof HTMLInputElement && one.type === "text") one.select();
    onWanted();
  }, [wanted, here, onWanted]);

  if (!here.length) return null;
  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event;
    if (!(target instanceof HTMLElement) || isComposing(event.nativeEvent) || event.metaKey || event.ctrlKey || event.altKey) return;
    const id = target.closest<HTMLElement>("[data-field]")?.dataset.field;
    const at = here.findIndex((field) => field.id === id);
    if (at < 0) return;
    const by = event.shiftKey ? -1 : 1;
    // The page after may not be drawn yet: the browser alone would leave the form.
    const leaves = event.key === "Tab" && at === (by > 0 ? here.length - 1 : 0);
    const enters = event.key === "Enter" && target.matches("input[type=text]");
    if ((leaves || enters) && form.step(here[at], by)) event.preventDefault();
  };

  return (
    <div
      ref={layer} className="cv-src-fields light" role="group" aria-label={t("toFill", { page })} style={{ ...box }} onKeyDown={onKeyDown}
      onFocus={({ target }) => setWriting(target.matches("input[type=text], textarea") ? target.dataset.field ?? null : null)}
      onBlur={() => setWriting(null)}
    >
      {here.map((field) => {
        const name = [field.part, field.label].filter(Boolean).join(", ") || t("field", { n: fields.indexOf(field) + 1 });
        const answer = writing === field.id ? undefined : comes.get(field.id);
        const one = { field, name, answer, readOnly, chosen: answer !== undefined && answer.id === form.chosen, write: form.write, fontSize: sizeIn(field, box, scale) };
        if (field.type === "check") return <Tick key={field.id} {...one} />;
        if (field.boxes) return <Buttons key={field.id} {...one} />;
        if (answer) return <NewWords key={field.id} {...one} answer={answer} />;
        return field.type === "choice" ? <Choice key={field.id} {...one} /> : <Words key={field.id} {...one} />;
      })}
    </div>
  );
}

interface OneProps { field: FormField; name: string; answer?: Comes; chosen: boolean; readOnly: boolean; fontSize: number; write: Form["write"] }

const looks = (field: FormField) => ({ "data-own": field.was !== undefined || undefined, "data-empty": field.value === "" || undefined });

/** As the gateway keeps it: a line only where the form has several, and no space at the ends of one. */
const kept = (field: FormField, text: string) => (field.lines ? text.replace(/\r\n?/g, "\n") : text.replace(/\s*[\r\n]+\s*/g, " ").trim());

function Words({ field, name, readOnly, fontSize, write }: OneProps) {
  // What is typed stands as it is typed, « Ana » and its space, as long as the document holds those words.
  const [draft, setDraft] = useState("");
  const value = kept(field, draft) === field.value ? draft : field.value;
  const Tag = field.lines ? "textarea" : "input";
  return (
    <Tag
      className="cv-f" data-field={field.id} {...looks(field)} aria-label={name} style={{ ...placeAt(field.box), fontSize }}
      {...(field.lines ? {} : { type: "text" })} value={value} maxLength={field.most} readOnly={readOnly} autoComplete="off"
      onChange={(event) => {
        const text = event.currentTarget.value;
        setDraft(text);
        if (kept(field, text) !== field.value) write(field, text);
      }}
      onBlur={() => setDraft("")}
    />
  );
}

function Choice({ field, name, readOnly, fontSize, write }: OneProps) {
  // A form can let one write what is not in its list: what it holds is shown with the rest.
  const options = [...new Set(["", ...(field.options ?? []), field.value])];
  return (
    <select
      className="cv-f" data-field={field.id} {...looks(field)} aria-label={name} disabled={readOnly} style={{ ...placeAt(field.box), fontSize }}
      value={field.value} onChange={(event) => write(field, event.currentTarget.value)}
    >
      {options.map((one) => <option key={one} value={one} disabled={one !== "" && !field.options?.includes(one)}>{one}</option>)}
    </select>
  );
}

function Tick({ field, name, answer, chosen, readOnly, write }: OneProps) {
  const t = useT(sourceWords);
  const on = field.value === "on";
  if (answer) {
    const comes = answer.value === "on";
    return (
      <NewMark field={field} box={field.box} answer={answer} chosen={chosen} label={`${name}. ${t("proposes")}. ${t(comes ? "ticked" : "unticked")}`}>
        <span className="cv-f-mark" data-goes={!comes || undefined}><Icon name={comes ? "check" : "close"} /></span>
      </NewMark>
    );
  }
  return (
    <span className="cv-f-one" data-field={field.id} style={placeAt(field.box)}>
      {field.was !== undefined && <span className="cv-f-mark">{on && <Icon name="check" />}</span>}
      <input type="checkbox" aria-label={name} checked={on} disabled={readOnly} onChange={(event) => write(field, event.currentTarget.checked ? "on" : "")} />
    </span>
  );
}

/** One of several, each with its own place on the page. */
function Buttons({ field, name, answer, chosen, readOnly, write }: OneProps) {
  const t = useT(sourceWords);
  return (
    <div role="radiogroup" aria-label={name} data-field={field.id}>
      {field.options?.map((option, i) => {
        const box = field.boxes?.[i];
        if (!box) return null;
        if (answer?.value === option) {
          return (
            <NewMark key={option} field={field} box={box} answer={answer} chosen={chosen} label={`${name}. ${t("proposes")}. ${option}`}>
              <span className="cv-f-mark" data-round=""><i /></span>
            </NewMark>
          );
        }
        return (
          <span key={option} className="cv-f-one" style={placeAt(box)}>
            {field.was !== undefined && <span className="cv-f-mark" data-round="">{field.value === option && <i />}</span>}
            <input type="radio" name={field.id} aria-label={option} checked={field.value === option} disabled={readOnly} onChange={() => write(field, option)} />
          </span>
        );
      })}
    </div>
  );
}

interface MarkProps { field: FormField; box: FieldBox; answer: Comes; chosen: boolean; label: string; children: React.ReactNode }

/** A tick that waits, decided at the foot of the page. */
function NewMark({ field, box, answer, chosen, label, children }: MarkProps) {
  return (
    <div
      className="cv-f-comes" role="group" tabIndex={0} aria-label={label} aria-current={chosen || undefined} data-field={field.id} data-change={answer.id}
      style={placeAt(box)} onFocus={() => choose(answer.id)} onClick={() => choose(answer.id)}
    >
      {children}
    </div>
  );
}

/** Words that wait. They may be longer than the field: they go past it, never out of the page. */
function NewWords({ field, name, answer, chosen, fontSize }: OneProps & { answer: Comes }) {
  const t = useT(sourceWords);
  const [left, top, width, height] = field.box;
  return (
    <div
      className="cv-f-comes" role="group" tabIndex={0} aria-label={`${name}. ${t("proposes")}`} aria-current={chosen || undefined}
      data-words="" data-lines={field.lines} data-field={field.id} data-change={answer.id}
      style={{ left: share(left), top: share(top), minWidth: share(width), maxWidth: share(field.lines ? width : 1 - left), minHeight: share(height), fontSize }}
      onFocus={() => choose(answer.id)} onClick={() => choose(answer.id)}
    >
      <CellWords was={field.value} now={answer.value} />
    </div>
  );
}
