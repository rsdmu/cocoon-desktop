import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { fieldWords } from "./words/fields.js";
import { useKitWords } from "./words.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import type { SearchProps } from "./props.js";
import { isComposing } from "./behaviour/keys.js";
import "./Search.css";

/** Long enough that a count is read once, and none while one types. */
const SETTLE = 700;

/** The search of a list. Its words belong to the page, so they are kept on return. */
export function Search({ label, value, onChange, found, placeholder, autoFocus, onEnter, className, style }: SearchProps) {
  const t = useKitWords(fieldWords);
  const input = useRef<HTMLInputElement>(null);
  const [told, setTold] = useState("");
  const known = value !== "" ? (found ?? "") : "";

  useEffect(() => {
    const settling = setTimeout(() => setTold(known), SETTLE);
    return () => clearTimeout(settling);
  }, [known]);

  const empty = () => {
    onChange("");
    input.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isComposing(event.nativeEvent)) return;
    if (event.key === "Enter" && onEnter) {
      event.preventDefault();
      onEnter();
    }
    // Escape empties first; the next one goes to whatever holds this search.
    if (event.key === "Escape" && value !== "") {
      event.preventDefault();
      event.stopPropagation();
      empty();
    }
  };

  return (
    <div className={["ct-search", className].filter(Boolean).join(" ")} style={style}>
      <span className="ct-search-glass" aria-hidden="true"><Icon name="search" /></span>
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {value !== "" && (
        <span className="ct-search-act"><IconButton icon="close" label={t("clearSearch")} onPress={empty} /></span>
      )}
      <span className="ct-search-said" role="status">{told}</span>
    </div>
  );
}
