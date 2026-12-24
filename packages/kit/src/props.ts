import type { CSSProperties, HTMLAttributes, KeyboardEvent, ReactNode, Ref } from "react";

/**
 * What every part of the kit takes. The parts are the « Instrument » kit of Cocoon Triage
 * (apps/web/src/lib/components/kit), written for React. A part names a token of `tokens.css`
 * and never writes a colour, a size, a corner or a duration.
 */
export type IconName =
  // the kit of Triage
  | "close" | "halt" | "back" | "chevron-down" | "chevron-up" | "chevron-right" | "search" | "minus" | "add"
  | "more" | "undo" | "redo" | "download" | "upload" | "share" | "delete" | "copy" | "edit" | "pin"
  | "eye" | "eye-off" | "check" | "retry" | "send" | "settings" | "help" | "menu" | "info" | "warning"
  // Cocoon's own acts, drawn on the same grid
  | "file" | "folder" | "text-doc" | "sheet" | "slides" | "email" | "scan" | "chat" | "canvas" | "history" | "save"
  | "plug" | "puzzle" | "phone" | "computer" | "word" | "globe" | "link" | "external" | "sun" | "moon" | "bold"
  | "italic" | "underline" | "heading" | "list" | "list-ordered" | "quote" | "table" | "image" | "align-left"
  | "align-center" | "align-right" | "sum" | "chart-bar" | "chart-line" | "chart-pie" | "at" | "slash" | "attach"
  | "expand" | "collapse" | "split" | "print" | "bell" | "key" | "shield" | "cpu" | "play" | "accept" | "reject";

export interface IconProps { name: IconName; size?: "m" | "l"; className?: string }

interface Placed { className?: string; style?: CSSProperties }

export interface ButtonProps extends Placed {
  children: ReactNode;
  /** One `solid` a screen. `plain`: a way out. `danger`: it destroys. */
  kind?: "solid" | "quiet" | "plain" | "danger";
  size?: "m" | "l";
  icon?: IconName;
  busy?: boolean;
  /** 0 to 1 when it is really known; else three pixels. */
  progress?: number | null;
  /** The word shown 1.6 s when `done` turns true: « Saved ». */
  done?: boolean;
  past?: string;
  /** Why it is closed, in words. It stays in reach of the keyboard. */
  why?: string;
  /** Held 0.9 s, or pressed twice, for what cannot be undone. `onPress` is then called at the end. */
  hold?: { how: string; again: string };
  onPress?: () => void;
  href?: string;
  type?: "button" | "submit";
  full?: boolean;
  id?: string;
  autoFocus?: boolean;
  "aria-describedby"?: string;
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
  "data-testid"?: string;
  ref?: Ref<HTMLButtonElement>;
}

export interface IconButtonProps extends Placed {
  icon: IconName;
  /** Its name, read out and shown as its tooltip. */
  label: string;
  keys?: string;
  why?: string;
  count?: number;
  tone?: "danger" | "warning";
  pressed?: boolean;
  expanded?: boolean;
  busy?: boolean;
  onPress?: () => void;
  "data-testid"?: string;
  ref?: Ref<HTMLButtonElement>;
}

export interface TooltipProps { text: string; keys?: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }

export type MenuItem =
  | { id: string; label: string; icon?: IconName; hint?: string; keys?: string; why?: string; danger?: boolean; checked?: boolean; onPress: () => void }
  | { id: string; kind: "line" }
  | { id: string; kind: "title"; label: string };

export interface MenuProps extends Placed {
  /** The control that opens it. */
  trigger: (props: { ref: Ref<HTMLButtonElement>; onPress: () => void; expanded: boolean }) => ReactNode;
  items: MenuItem[];
  label: string;
  side?: "bottom-start" | "bottom-end" | "top-start" | "top-end";
}

export interface ToolRailItem {
  id: string; icon: IconName; label: string; keys?: string; pressed?: boolean; why?: string; onPress: () => void;
  /** A thin line before it. */
  line?: boolean;
}
export interface ToolRailProps extends Placed { items: ToolRailItem[]; label: string; vertical?: boolean; /** What does not fit goes in « More ». */ end?: ReactNode }

export interface FieldProps extends Placed {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** `area` grows with its words. */
  as?: "input" | "area" | "select";
  type?: "text" | "email" | "url" | "number" | "password";
  options?: Array<{ value: string; label: string }>;
  hint?: string;
  wrong?: string;
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  /** The label is read out and not drawn. */
  bare?: boolean;
  /** The label at the left of the field, as in a settings panel. */
  inline?: boolean;
  end?: ReactNode;
  onEnter?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  autoComplete?: string;
  "data-testid"?: string;
}

export interface ChoiceProps extends Placed {
  as?: "check" | "radio" | "switch";
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  why?: string;
  busy?: boolean;
  "data-testid"?: string;
}

export interface SearchProps extends Placed { label: string; value: string; onChange: (value: string) => void; /** « 3 found », read out. */ found?: string; placeholder?: string; autoFocus?: boolean; onEnter?: () => void }

export interface SegmentProps extends Placed {
  label: string;
  items: Array<{ id: string; label: string; icon?: IconName; count?: number; why?: string }>;
  value: string;
  onChange: (id: string) => void;
  /** `tabs`: it shows a panel each, with ids `${idBase}-tab-${id}` and `${idBase}-panel-${id}`. */
  as?: "radio" | "tabs";
  idBase?: string;
  full?: boolean;
}

export interface FileDropProps extends Placed { label: string; hint?: string; accept?: string; multiple?: boolean; busy?: boolean; onFiles: (files: File[]) => void; /** The native picker, when the window has one. */ onPick?: () => void }

export interface PanelProps extends Placed {
  open: boolean; onClose: () => void; title: string; of?: string;
  /** Beside the work, or over it. On a phone always a sheet from the foot. */
  mode?: "docked" | "over"; count?: number;
  tabs?: SegmentProps["items"]; tab?: string; onTab?: (id: string) => void;
  onBack?: () => void; foot?: ReactNode; children: ReactNode;
}

export interface DialogProps {
  open: boolean; onClose: () => void; title: string;
  /** `s`: a question. `m`: a form. `l`: a viewer. */
  size?: "s" | "m" | "l";
  /** The acts, the solid one last. */
  acts?: ReactNode;
  /** Something would be lost: it asks before it closes, in these words. */
  unsaved?: { question: string; leave: string; stay: string } | null;
  children: ReactNode;
  "data-testid"?: string;
}

export interface PopoverProps extends Placed { open: boolean; onClose: () => void; anchor: HTMLElement | DOMRect | null; label: string; side?: MenuProps["side"]; children: ReactNode; /** The focus stays where it is: a list under a field. */ passive?: boolean }

export interface ToastInput { text: string; tone?: "plain" | "success" | "warning" | "danger"; act?: { label: string; onPress: () => void }; /** Default 6 s; an act or a danger stays until it is closed. */ stay?: boolean }

export interface RowProps extends Placed { start?: ReactNode; title: ReactNode; line?: ReactNode; end?: ReactNode; onPress?: () => void; href?: string; chosen?: boolean; why?: string; /** Buttons that show under the pointer or the focus, always on a phone. */ acts?: ReactNode; "data-testid"?: string }

export interface ListProps extends Placed { label: string; children: ReactNode; /** Lines between rows. */ lined?: boolean }

export interface ChipProps extends Placed { label: string; icon?: IconName; tone?: "plain" | "accent" | "success" | "warning" | "danger" | "info"; onRemove?: () => void; removeLabel?: string; onPress?: () => void; "data-testid"?: string }

export interface NoticeProps extends Placed { tone?: "plain" | "info" | "success" | "warning" | "danger"; title?: string; children?: ReactNode; acts?: ReactNode; onClose?: () => void; closeLabel?: string; "data-testid"?: string }

/** A whole place that is empty, waits or failed. `scene` draws nothing any more: do not write it. */
export interface StateProps extends Placed { kind: "empty" | "wait" | "failed"; title: string; line?: ReactNode; acts?: ReactNode; scene?: "desk" | "search" | "plug" | "none" }

export interface StatusProps extends Placed { tone: "plain" | "work" | "success" | "warning" | "danger" | "info"; label: string }

export interface ProgressProps extends Placed { label: string; value: number | null; line?: string }

export interface StepsProps extends Placed { label: string; items: Array<{ id: string; label: string; detail?: string; status: "waiting" | "running" | "done" | "failed" }> }

export interface SkeletonProps extends Placed { lines?: number; shape?: "text" | "row" | "card" | "page"; label: string }

export interface SaveMarkProps extends Placed { state: "saved" | "saving" | "unsaved" | "failed"; label: string; onRetry?: () => void }

export interface PixelsProps { label?: string }
export interface MarkProps { cell?: 2 | 3; waiting?: boolean }
export interface WordmarkProps extends Placed { waiting?: boolean }

export interface BarProps extends Placed { label: string; start?: ReactNode; title?: ReactNode; middle?: ReactNode; end?: ReactNode; place?: "top" | "foot" }

export interface PageHeadProps extends Placed { title: string; /** Where one came from, in words. */ back: { label: string; onPress: () => void }; end?: ReactNode; /** Of the title: it names its page and takes the focus. */ id?: string }

export interface KeyHintProps { keys: string }

export type Pressing = Pick<HTMLAttributes<HTMLElement>, "onKeyDown">;
export type KeyPress = KeyboardEvent<HTMLElement>;
