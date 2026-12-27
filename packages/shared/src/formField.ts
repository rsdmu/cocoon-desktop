/** Left, top, width and height, as shares of the page as displayed. */
export type FieldBox = [number, number, number, number];

/** A field of a PDF form. They come in the order one fills them. */
export interface FormField {
  id: string;
  page: number;
  box: FieldBox;
  /** Of a choice drawn as buttons: one for each option, in the same order. */
  boxes?: FieldBox[];
  /** What the form asks, in its own words. Empty when nothing says it. */
  label: string;
  /** The title it stands under: « Emergency contact ». */
  part?: string;
  type: "text" | "check" | "choice" | "signature";
  /** « on » for a ticked box, one of `options` for a choice. */
  value: string;
  /** What the file holds. Only when `value` is something else. */
  was?: string;
  options?: string[];
  /** It holds several lines. */
  lines?: true;
  /** It holds this many letters at most. */
  most?: number;
  /** The file lets nobody write in it. */
  locked?: true;
}
