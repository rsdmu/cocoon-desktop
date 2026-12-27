import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { fieldWords } from "./words/fields.js";
import { useKitWords } from "./words.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import type { FieldProps } from "./props.js";
import { isComposing } from "./behaviour/keys.js";
import "./Field.css";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const growsAlone = () => typeof CSS !== "undefined" && Boolean(CSS.supports?.("field-sizing", "content"));

/**
 * One field: its label, the native control, and what is told under it. The control stays native,
 * so the lists and the keyboards of a phone and password managers keep working.
 */
export function Field(props: FieldProps) {
  const { label, value, onChange, as = "input", type = "text", options = [], hint, wrong, placeholder, required } = props;
  const { readOnly, bare, inline, end, onEnter, onBlur, autoFocus, autoComplete, className, style } = props;
  const t = useKitWords(fieldWords);
  const id = useId();
  const control = useRef<Control | null>(null);
  const [shown, setShown] = useState(false);
  const secret = as === "input" && type === "password";

  // Where the browser cannot size a field to its words, it is measured.
  useLayoutEffect(() => {
    const area = control.current;
    if (as !== "area" || !area || growsAlone()) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [as, value]);

  // A browser offers to keep a password only if it leaves as one.
  useEffect(() => {
    const form = secret ? control.current?.form : null;
    if (!form) return;
    const hide = () => setShown(false);
    form.addEventListener("submit", hide, true);
    return () => form.removeEventListener("submit", hide, true);
  }, [secret]);

  /** The edge and the unit belong to the field: a press there goes into it. */
  const into = (event: MouseEvent) => {
    if ((event.target as Element).closest("input, select, textarea, button, a")) return;
    event.preventDefault();
    control.current?.focus();
  };

  /** In an area Enter breaks the line; with Ctrl or Cmd it is the act. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || isComposing(event.nativeEvent) || !onEnter) return;
    if (as === "area" && !event.metaKey && !event.ctrlKey) return;
    event.preventDefault();
    onEnter();
  };

  const shared = {
    id,
    value,
    required,
    autoFocus,
    onBlur,
    onKeyDown,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    "aria-invalid": wrong ? true : undefined,
    "aria-describedby": [wrong && `${id}-wrong`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined,
    "data-testid": props["data-testid"],
  };
  const hold = (node: Control | null) => {
    control.current = node;
  };
  const known = options.some((option) => option.value === value);

  return (
    <div
      className={["ct-field", inline && "is-inline", bare && "is-bare", wrong && "is-wrong", className].filter(Boolean).join(" ")}
      style={style}
    >
      <label className="ct-field-label" htmlFor={id}>{label}</label>
      <div className="ct-field-box" onMouseDown={into}>
        {as === "area" && (
          <textarea {...shared} ref={hold} rows={1} readOnly={readOnly} placeholder={placeholder} autoComplete={autoComplete} />
        )}
        {as === "select" && (
          <>
            <select {...shared} ref={hold} disabled={readOnly} autoComplete={autoComplete}>
              {!known && <option value={value} disabled hidden>{placeholder ?? ""}</option>}
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <span className="ct-field-arrow" aria-hidden="true"><Icon name="chevron-down" /></span>
          </>
        )}
        {as === "input" && (
          <input
            {...shared}
            ref={hold}
            type={secret && shown ? "text" : type}
            readOnly={readOnly}
            placeholder={placeholder}
            autoComplete={autoComplete}
            autoCapitalize={secret ? "off" : undefined}
            spellCheck={secret ? false : undefined}
          />
        )}
        {secret && (
          // The eye never takes the focus from the word being typed.
          <span className="ct-field-act" onMouseDown={(event) => document.activeElement === control.current && event.preventDefault()}>
            <IconButton
              icon={shown ? "eye-off" : "eye"}
              label={t(shown ? "hidePassword" : "showPassword")}
              onPress={() => setShown(!shown)}
            />
          </span>
        )}
        {end && <span className="ct-field-end">{end}</span>}
      </div>
      <div className="ct-field-under">
        {/* Always there, so that a word that comes into it is said. */}
        <div role="status">
          {wrong && <p className="ct-field-wrong" id={`${id}-wrong`}><Icon name="warning" /><span>{wrong}</span></p>}
        </div>
        {hint && <p className="ct-field-hint" id={`${id}-hint`}>{hint}</p>}
      </div>
    </div>
  );
}
