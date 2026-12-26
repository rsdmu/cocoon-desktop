import { useId, useRef, useState, type ReactNode } from "react";
import { Chip, isComposing } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { emailWords } from "../../../i18n/email.js";
import { addAddresses, addressOf, nameOf } from "./address.js";

interface AddressFieldProps { label: string; value: string[]; readOnly: boolean; onChange: (list: string[]) => void; autoFocus?: boolean; end?: ReactNode }

/** People, one chip each. What is not an address stays in the field, where it can be corrected. */
export function AddressField({ label, value, readOnly, onChange, autoFocus, end }: AddressFieldProps) {
  const t = useT(emailWords);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState("");
  const [said, say] = useState("");

  const take = (typed: string): boolean => {
    if (!typed.trim()) { setText(""); setWrong(""); return true; }
    const result = addAddresses(value, typed);
    setText(result.wrong.join(", "));
    setWrong(result.wrong.length ? t("notAddress", { text: result.wrong[0] }) : "");
    if (result.added.length) onChange(result.list);
    say(result.added.length > 1 ? t("addedMany", { n: result.added.length }) : result.added.length ? t("added", { name: nameOf(result.added[0]) }) : result.twice.length ? t("twice", { name: nameOf(result.twice[0]) }) : "");
    return result.wrong.length === 0;
  };
  const drop = (entry: string) => {
    onChange(value.filter((one) => one !== entry));
    say(t("removed", { name: nameOf(entry) }));
    input.current?.focus();
  };

  return (
    <div className="cv-mail-row" onClick={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
      <label htmlFor={id}>{label}</label>
      <div className="cv-mail-names">
        {value.map((entry) => (
          <span key={entry} title={addressOf(entry)} className="cv-mail-chip">
            <Chip label={nameOf(entry)} onRemove={readOnly ? undefined : () => drop(entry)} removeLabel={t("remove", { name: nameOf(entry) })} />
          </span>
        ))}
        {!readOnly && (
          <input
            ref={input} id={id} type="text" autoFocus={autoFocus} inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false}
            value={text} aria-invalid={wrong ? true : undefined} aria-describedby={wrong ? `${id}-wrong` : undefined}
            onChange={(e) => { setText(e.target.value); if (wrong) setWrong(""); }}
            onBlur={() => take(text)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text/plain");
              if (!/[,;\r\n\t@]/.test(pasted)) return;
              e.preventDefault();
              take(text ? `${text}${pasted}` : pasted);
            }}
            onKeyDown={(e) => {
              if (isComposing(e.nativeEvent)) return;
              if (e.key === "Enter" || e.key === "," || e.key === ";" || (e.key === " " && /@.+\../.test(text) && !text.includes("<"))) {
                // A comma inside "Roy, Luc" belongs to the name.
                if ((text.split('"').length - 1) % 2 === 1 && e.key !== "Enter") return;
                e.preventDefault();
                take(text);
              } else if (e.key === "Backspace" && !text && value.length) {
                e.preventDefault();
                drop(value[value.length - 1]);
              }
            }}
          />
        )}
        {readOnly && value.length === 0 && <span className="cv-mail-none">{t("none")}</span>}
      </div>
      {end}
      {wrong && <p id={`${id}-wrong`} className="cv-mail-wrong" role="alert">{wrong}</p>}
      <span className="cv-mail-sr" role="status">{said}</span>
    </div>
  );
}
