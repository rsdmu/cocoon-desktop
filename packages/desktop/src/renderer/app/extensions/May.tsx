import type { ReactNode } from "react";
import { Choice, Icon, type IconName } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { extensionWords } from "../../i18n/extensions.js";
import "./Extensions.css";

/** What an extension may do, seen before it is read: it does, it asks, it never does, beware. */
type Mark = "does" | "asks" | "never" | "beware";
const icons: Record<Mark, IconName> = { does: "check", asks: "shield", never: "close", beware: "warning" };

export interface Fact { mark: Mark; text: ReactNode; id: string }

export function Facts({ items }: { items: Fact[] }) {
  return (
    <ul className="ex-facts">
      {items.map((one) => <li key={one.id} data-mark={one.mark}><Icon name={icons[one.mark]} /><span>{one.text}</span></li>)}
    </ul>
  );
}

/** « Reaches a.ca, b.ca »: each address whole, to be read letter by letter. */
export function Hosts({ hosts }: { hosts: string[] }) {
  const t = useT(extensionWords);
  const [before, after] = t("remote", { hosts: "\n" }).split("\n");
  return <>{before}{hosts.map((host, at) => <span key={host}>{at ? ", " : ""}<span className="ex-host">{host}</span></span>)}{after}</>;
}

export interface Ability { id: string; label: ReactNode; hint?: ReactNode; on: boolean; busy?: boolean; access: "read" | "write" }

/** The same, once it is on: one switch for each thing, under what is true of all of them. */
export function Abilities({ items, onTurn, asks }: { items: Ability[]; onTurn: (id: string, on: boolean) => void; /** Before what asks first: the switch of all of it. */ asks?: ReactNode }) {
  const t = useT(extensionWords);
  const group = (access: Ability["access"]) => {
    const own = items.filter((one) => one.access === access);
    const all = access === "write" ? asks : null;
    if (own.length === 0 && !all) return null;
    return (
      <section className="ex-part">
        <h3>{t(access === "read" ? "reads" : "asks")}</h3>
        {all}
        {own.map((one) => (
          <Choice key={one.id} as="switch" label={one.label} hint={one.hint} checked={one.on} busy={one.busy} onChange={(on) => onTurn(one.id, on)} />
        ))}
      </section>
    );
  };
  return <>{group("read")}{group("write")}</>;
}

export function More({ title, children }: { title?: string; children: ReactNode }) {
  const t = useT(extensionWords);
  return (
    <details className="ex-more">
      <summary><Icon name="chevron-right" />{title ?? t("details")}</summary>
      <div className="ex-stack">{children}</div>
    </details>
  );
}
