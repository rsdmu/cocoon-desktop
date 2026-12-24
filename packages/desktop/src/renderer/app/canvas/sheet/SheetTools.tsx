import { cellText, columnName, type Cell, type LocaleCode } from "@cocoon/shared";
import { Button, IconButton, Menu, type MenuItem } from "@cocoon/kit";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import { type Range } from "./range.js";

export type CellAct = "copy" | "cut" | "paste" | "clear" | "fillDown" | "fillRight" | "rowAbove" | "rowBelow" | "colLeft" | "colRight" | "deleteRows" | "deleteCols";
type Format = NonNullable<Cell["format"]>;
const FORMATS: Format[] = ["general", "number", "currency", "percent", "date"];

interface SheetToolsProps {
  t: T<SheetWord>;
  range: Range;
  active: Cell | undefined;
  narrow: boolean;
  locale: LocaleCode;
  onBold: () => void;
  onFormat: (format: Format) => void;
  onSum: () => void;
  onChart: () => void;
  onAct: (act: CellAct) => void;
}

/** What is done often stands beside the cell; everything else is in « More », and on a phone all of it. */
export function SheetTools({ t, range, active, narrow, locale, onBold, onFormat, onSum, onChart, onAct }: SheetToolsProps) {
  const format = active?.format ?? "general";
  const rows = range.top === range.bottom ? `${range.top + 1}` : `${range.top + 1}–${range.bottom + 1}`;
  const cols = range.left === range.right ? columnName(range.left) : `${columnName(range.left)}–${columnName(range.right)}`;
  const act = (id: CellAct, extra?: Partial<Extract<MenuItem, { onPress: () => void }>>, label?: string): MenuItem => ({ id, label: label ?? t(id as SheetWord), onPress: () => onAct(id), ...extra });
  // Each format shows what it makes of the number that is there.
  const sample = typeof active?.value === "number" ? active.value : 1234.5;
  const formats: MenuItem[] = FORMATS.map((id) => ({
    id, label: t(id), checked: id === format, hint: cellText({ value: sample, format: id }, locale), onPress: () => onFormat(id),
  }));
  const more: MenuItem[] = [
    ...(narrow ? [
      { id: "bold", label: t("bold"), icon: "bold", checked: !!active?.bold, onPress: onBold },
      { id: "sum", label: t("sum"), icon: "sum", onPress: onSum },
    ] satisfies MenuItem[] : []),
    { id: "chart", label: t("addChart"), icon: "chart-bar", onPress: onChart },
    ...(narrow ? [{ id: "l0", kind: "title", label: t("format") } satisfies MenuItem, ...formats] : []),
    { id: "l1", kind: "line" },
    act("cut", { keys: "Mod+X" }), act("copy", { keys: "Mod+C" }), act("paste", { keys: "Mod+V" }), act("clear"),
    { id: "l2", kind: "line" },
    act("fillDown", { keys: "Mod+D" }), act("fillRight"),
    { id: "l3", kind: "line" },
    act("rowAbove"), act("rowBelow"), act("colLeft"), act("colRight"),
    { id: "l4", kind: "line" },
    act("deleteRows", { danger: true }, t(range.top === range.bottom ? "deleteRow" : "deleteRows", { names: rows })),
    act("deleteCols", { danger: true }, t(range.left === range.right ? "deleteCol" : "deleteCols", { names: cols })),
  ];
  return (
    <div className="csh-tools" role="toolbar" aria-label={t("tools")}>
      {!narrow && (
        <>
          <Menu
            label={t("format")} side="bottom-end" items={formats}
            trigger={({ ref, onPress, expanded }) => <Button ref={ref} kind="plain" onPress={onPress} aria-expanded={expanded}>{t("format")}</Button>}
          />
          <IconButton icon="bold" label={t("bold")} keys="Mod+B" pressed={!!active?.bold} onPress={onBold} />
          <IconButton icon="sum" label={t("sum")} onPress={onSum} />
        </>
      )}
      <Menu
        label={t("more")} side="bottom-end" items={more}
        trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
      />
    </div>
  );
}
