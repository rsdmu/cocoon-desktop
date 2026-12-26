import { isForOffice, isOwn, isWhom } from "./labels.js";

/** Whom a field of a page is about: the closest line over it that says so, else its heading. `near`: the closest first. */
export const partOf = (near: readonly string[], heading: string): string => near.find((line) => isWhom(line) || isOwn(line) || isForOffice(line)) ?? heading;
