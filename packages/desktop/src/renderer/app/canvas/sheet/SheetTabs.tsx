import { useRef, useState } from "react";
import { newId, type DocOp, type Sheet } from "@cocoon/shared";
import { Button, Dialog, Field, IconButton, Menu } from "@cocoon/kit";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";

interface SheetTabsProps {
  sheets: Sheet[];
  value: string;
  readOnly: boolean;
  t: T<SheetWord>;
  onPick: (id: string) => void;
  onEdit: (ops: DocOp[]) => void;
}

export function newSheet(sheets: Sheet[], t: T<SheetWord>): Sheet {
  let n = sheets.length + 1;
  while (sheets.some((s) => s.name === t("sheetName", { n }))) n++;
  return { id: newId("sh"), name: t("sheetName", { n }), rows: [], charts: [] };
}

export function SheetTabs({ sheets, value, readOnly, t, onPick, onEdit }: SheetTabsProps) {
  const [asked, setAsked] = useState<{ kind: "rename" | "delete"; sheet: Sheet } | null>(null);
  const [name, setName] = useState("");
  const tabs = useRef<HTMLDivElement>(null);
  const rename = (sheet: Sheet) => { setName(sheet.name); setAsked({ kind: "rename", sheet }); };

  const clean = name.trim();
  const wrong = !/^[^:\\/?*[\]]{1,31}$/.test(clean) ? t("nameBad")
    : sheets.some((s) => s.id !== asked?.sheet.id && s.name.toLowerCase() === clean.toLowerCase()) ? t("nameTaken") : undefined;
  const saveName = () => {
    if (wrong || !asked) return;
    if (clean !== asked.sheet.name) onEdit([{ op: "rename_sheet", sheetId: asked.sheet.id, name: clean }]);
    setAsked(null);
  };
  const remove = () => {
    if (!asked) return;
    const index = sheets.findIndex((s) => s.id === asked.sheet.id);
    const next = sheets[index + 1] ?? sheets[index - 1];
    setAsked(null);
    onEdit([{ op: "delete_sheet", sheetId: asked.sheet.id }]);
    if (next) onPick(next.id);
  };

  return (
    <div className="csh-tabs">
      <div
        ref={tabs} role="tablist" aria-label={t("sheets")} className="csh-tablist"
        onKeyDown={(e) => {
          const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = (sheets.findIndex((s) => s.id === value) + step + sheets.length) % sheets.length;
          onPick(sheets[next].id);
          tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
        }}
      >
        {sheets.map((sheet) => (
          <button
            key={sheet.id} type="button" role="tab" aria-selected={sheet.id === value} tabIndex={sheet.id === value ? 0 : -1}
            className="csh-tab" onClick={() => onPick(sheet.id)} onDoubleClick={() => !readOnly && rename(sheet)}
          >
            {sheet.name}
          </button>
        ))}
      </div>
      {!readOnly && (
        <>
          <Menu
            label={t("sheetMenu", { name: sheets.find((s) => s.id === value)?.name ?? "" })} side="top-start"
            items={[
              { id: "rename", label: t("rename"), icon: "edit", onPress: () => { const s = sheets.find((x) => x.id === value); if (s) rename(s); } },
              { id: "delete", label: t("delete"), icon: "delete", danger: true, why: sheets.length < 2 ? t("lastSheet") : undefined,
                onPress: () => { const sheet = sheets.find((x) => x.id === value); if (sheet) setAsked({ kind: "delete", sheet }); } },
            ]}
            trigger={({ ref, onPress, expanded }) => (
              <IconButton ref={ref} icon="more" label={t("sheetMenu", { name: sheets.find((s) => s.id === value)?.name ?? "" })} expanded={expanded} onPress={onPress} />
            )}
          />
          <IconButton icon="add" label={t("addSheet")} onPress={() => { const sheet = newSheet(sheets, t); onEdit([{ op: "add_sheet", sheet }]); onPick(sheet.id); }} />
        </>
      )}
      <Dialog
        open={asked?.kind === "rename"} onClose={() => setAsked(null)} title={t("renameTitle")} size="s"
        acts={<><Button kind="plain" onPress={() => setAsked(null)}>{t("cancel")}</Button><Button kind="solid" why={wrong} onPress={saveName}>{t("save")}</Button></>}
      >
        <Field label={t("name")} value={name} onChange={setName} wrong={wrong} onEnter={saveName} autoFocus />
      </Dialog>
      <Dialog
        open={asked?.kind === "delete"} onClose={() => setAsked(null)} title={t("deleteSheet", { name: asked?.sheet.name ?? "" })} size="s"
        acts={<><Button kind="plain" onPress={() => setAsked(null)}>{t("keep")}</Button><Button kind="danger" onPress={remove}>{t("delete")}</Button></>}
      >
        <p className="csh-line">{t("deleteSheetLine")}</p>
      </Dialog>
    </div>
  );
}
