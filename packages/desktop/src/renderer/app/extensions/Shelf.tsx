import { useState, type ReactNode } from "react";
import { Choice, IconButton, List, Pixels, Row, Search } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { extensionWords } from "../../i18n/extensions.js";
import { shellWords } from "../../i18n/shell.js";
import { go } from "../areas.js";
import "./Extensions.css";

/** One thing that can be turned on: a name, one line, a switch. */
export interface Extension {
  id: string;
  name: string;
  line: string;
  on: boolean;
  /** Something is on its way: the switch waits, or the pixels stand for it. */
  busy?: boolean;
  /** Said before the switch, when the switch alone would mislead. */
  note?: ReactNode;
  /** What needs the person, in place of the switch. */
  need?: ReactNode;
  /** More words that find it. */
  also?: string;
}

export interface ShelfGroup { name?: string; items: Extension[] }

interface ShelfProps {
  title: string;
  /** The one act of the page, beside its title. */
  act?: ReactNode;
  groups: ShelfGroup[];
  chosen?: string;
  /** Before the id, in `data-testid`. */
  kind: string;
  onOpen: (id: string) => void;
  onTurn: (id: string, on: boolean) => void;
  children?: ReactNode;
}

/** Fewer are found with the eye. */
const SEARCH_FROM = 10;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The page of one kind of extension. Connections and plugins are this page with their own groups. */
export function Shelf({ title, act, groups, chosen, kind, onOpen, onTurn, children }: ShelfProps) {
  const t = useT(extensionWords);
  const shell = useT(shellWords);
  const [query, setQuery] = useState("");
  const asked = plain(query.trim()).split(/\s+/);
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  const shown = groups
    .map((group) => ({ ...group, items: group.items.filter((one) => asked.every((word) => plain(`${one.name} ${one.line} ${one.also ?? ""}`).includes(word))) }))
    .filter((group) => group.items.length > 0);
  return (
    <div className="ex-page" data-testid={`${kind}s-page`}>
      <header className="ex-top">
        <IconButton icon="back" label={shell("settings")} onPress={() => go({ page: "settings" })} />
        <h1>{title}</h1>
        {act}
      </header>
      {count >= SEARCH_FROM ? <Search label={t("search")} placeholder={t("search")} value={query} onChange={setQuery} /> : null}
      {count > 0 && shown.length === 0 ? <p className="ex-quiet" role="status">{t("nothing", { query: query.trim() })}</p> : null}
      {shown.map((group) => (
        <section className="ex-group" key={group.name ?? title}>
          {/* One group needs no name beside the title of the page. */}
          {group.name && shown.length > 1 ? <h2>{group.name}</h2> : null}
          <List label={group.name ?? title} lined>
            {group.items.map((one) => (
              <Row
                key={one.id}
                className="ex-row"
                title={one.name}
                line={one.line}
                chosen={one.id === chosen}
                onPress={() => onOpen(one.id)}
                data-testid={`${kind}-${one.id}`}
                end={one.need ?? (
                  <>
                    {one.busy ? <Pixels /> : one.note}
                    <Choice as="switch" label={<span className="ex-heard">{t("turn", { name: one.name })}</span>} checked={one.on} busy={one.busy} onChange={(on) => onTurn(one.id, on)} />
                  </>
                )}
              />
            ))}
          </List>
        </section>
      ))}
      {children}
    </div>
  );
}
