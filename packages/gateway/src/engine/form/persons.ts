import { isName } from "./about.js";
import type { Fact } from "./facts.js";
import type { Field } from "./fields.js";
import { ofTheWriter, type Asked } from "./labels.js";
import { numbered } from "./pieces.js";
import { evened, roleOf } from "./whom.js";

/** Several persons of one kind: « Parent 1 » and « Parent 2 », two columns, four rows of contacts. */

export interface Wanted extends Asked {
  field: Field;
  /** Which one of the persons of its kind, from 0; null when nobody knows. */
  which?: number | null;
}

const PARENT = /^(?:mother|father|parent|guardian|adult)$/;
const COUNTED = /^(?:emergency|reference|contact|authorized|family|relative|witness|beneficiary|heir)$/;
/** « mother », « guardian+parent »: one kind of person. Empty for what is counted in no order, or is no person. */
function kindOf(role: string): string {
  const roles = role.split("+");
  if (roles.every((one) => PARENT.test(one))) return role === "adult" ? "" : "parent";
  if (roles.every((one) => /^(?:child|student)$/.test(one))) return "child";
  return COUNTED.test(role) ? role : "";
}

interface At {
  sheet: string | number;
  row: number;
  col: number;
}
const placeOf = ({ pdf, cell, blockId, from }: Field, i: number): At => (pdf ? { sheet: pdf.page, row: pdf.box[1], col: pdf.box[0] } : cell ? { sheet: blockId, ...cell } : { sheet: "", row: i, col: from });
/** Of the height of a page, and of its width. */
const [LEVEL, ALIGNED] = [0.008, 0.02];

/** Who a block of fields is about: it starts with a name. */
interface Block {
  col: number;
  role: string;
  keys: Set<string>;
}

const sameKind = (a: { role: string }, b: { role: string }): boolean => kindOf(a.role) === kindOf(b.role);

/** The fields of one part, person by person: a name asked again, or of another kind of person, under the first or beside it, starts another one. */
function blocksOf(all: readonly Wanted[], at: ReadonlyMap<Wanted, At>): Map<Wanted, Block> {
  const out = new Map<Wanted, Block>();
  let across: Block[] = [];
  const rows: Wanted[][] = [];
  for (const one of all) {
    const [here, last] = [at.get(one)!, rows.at(-1)?.[0] && at.get(rows.at(-1)![0]!)!];
    if (last && last.sheet === here.sheet && Math.abs(last.row - here.row) < LEVEL) rows.at(-1)!.push(one);
    else rows.push([one]);
  }
  for (const row of rows) {
    const under = (one: Wanted): Block | undefined => {
      const block = across.filter(({ col }) => col <= at.get(one)!.col + ALIGNED).at(-1) ?? across[0];
      // « Next of kin's phone », after the emergency contact: of the one named before. In columns, the column says who.
      return block && across.length === 1 && !sameKind(block, one) ? [...out.values()].findLast((other) => sameKind(other, one)) : block;
    };
    const name = row.find(isName);
    if (name && (!across.length || row.some((one) => isName(one) && (!under(one) || under(one)!.keys.has(one.key))))) {
      across = row.filter((one) => one.key === name.key).map((one) => ({ col: at.get(one)!.col, role: one.role, keys: new Set() }));
    }
    for (const one of row) {
      const block = under(one);
      if (!block) continue;
      out.set(one, block);
      block.keys.add(one.key);
    }
  }
  return out;
}

/** Say of each field which person it is about, when the form asks about several of one kind. */
export function counted(wanted: readonly Wanted[]): Wanted[] {
  const at = new Map(wanted.map((one, i) => [one, placeOf(one.field, i)]));
  const out = new Map<Wanted, Wanted>();
  for (const part of new Set(wanted.map(({ field }) => field.part))) {
    const here = wanted.filter((one) => one.field.part === part && kindOf(one.role));
    const title = numbered(part);
    const blocks = blocksOf(here, at);
    const order = [...new Set(blocks.values())];
    const ofTitle = kindOf(roleOf(title.plain));
    const met = new Set<string>();
    for (const one of here) {
      const block = blocks.get(one);
      const role = block && order.length > 1 ? block.role : one.role;
      const alike = order.filter((other) => kindOf(other.role) === kindOf(role));
      const nth = block ? alike.indexOf(block) : -1;
      const { nth: said, ofPerson } = one.field;
      let which: number | null | undefined;
      // « Child 2. Date of birth », under « Child 1 »: nobody knows.
      if (title.ofPerson && kindOf(role) === ofTitle) which = alike.length > 1 || (ofPerson && said !== title.nth) ? null : title.nth! - 1;
      else if (ofPerson) which = said! - 1;
      else if (order.length > 1) which = !block || (said && ![nth, order.indexOf(block)].includes(said - 1)) ? null : nth;
      const id = `${role} ${which} ${one.key} ${said}`;
      if (which !== undefined && met.has(id)) which = null;
      met.add(id);
      out.set(one, which === undefined ? one : { ...one, role, which });
    }
  }
  return wanted.map((one) => out.get(one) ?? one);
}

export interface Someone {
  role: string;
  facts: Fact[];
  /** « Child 2 », in the files. */
  nth?: number;
}

/** The persons that the files name, in their order: a new title or another name starts another one. */
export function peopleIn(facts: readonly Fact[]): Someone[] {
  const people: Array<Someone & { part: string }> = [];
  for (const fact of facts.filter(({ role }) => kindOf(role))) {
    const title = numbered(fact.part);
    const nth = fact.ofPerson ? fact.nth : title.ofPerson && title.nth;
    const last = people.findLast(({ role }) => role === fact.role);
    const renamed = isName(fact) && last?.facts.some((other) => isName(other) && (other.key === fact.key || other.key === "name" || fact.key === "name") && other.value !== fact.value);
    if (!last || last.part !== fact.part || last.nth !== nth || renamed) people.push({ role: fact.role, facts: [fact], part: fact.part, nth });
    else last.facts.push(fact);
  }
  // « The child's allergies », further on: of the only child that was named.
  const named = people.filter((one) => one.facts.some(isName));
  for (const one of people.filter((other) => !named.includes(other))) {
    const same = named.filter(({ role }) => role === one.role);
    if (same.length === 1) same[0]!.facts.push(...one.facts);
    else if (!same.length) named.push(one);
  }
  return named;
}

/** « Contact » and « Contact 2 »: the one without a number takes the first place that is free. */
function inOrder(people: readonly Someone[]): Array<[number, Someone]> {
  const taken = new Set(people.map(({ nth }) => nth));
  return people.map((one) => {
    let place = one.nth ?? 1;
    while (!one.nth && taken.has(place)) place++;
    taken.add(place);
    return [place, one];
  });
}

const KIN: Readonly<Record<string, readonly [string, string]>> = { mother: ["mother", "mère"], father: ["father", "père"] };

/** What the files say of the person that a field is about, or of each of those it may be; null when the form asks about one only, and in the usual way. */
export function ofPerson({ role, which, key, field }: Wanted, people: readonly Someone[], facts: readonly Fact[], all: readonly Wanted[]): ReadonlyArray<readonly Fact[]> | null {
  const kind = kindOf(role);
  if (which === null) return [];
  if (!kind || (which === undefined && kind !== "parent")) return null;
  const kin = role.split("+").filter((one) => KIN[one]);
  let same = people.filter((one) => kindOf(one.role) === kind && (!kin.length || kin.includes(one.role)));
  // « My child », in one's own notes: their parent is who wrote them, unless the form asks for the writer, and then for their parents.
  const writer = role.includes("adult") || (people.some((one) => one.role === "child") && !all.some((one) => !one.role && isName(one) && ofTheWriter(`${one.field.part} ${one.field.label}`)));
  if (kind === "parent" && !kin.length && !same.length && writer) same = [{ role: "", facts: facts.filter((fact) => !fact.role) }];
  // « Father », beside « Mother »: the word says which one.
  const right = which === undefined || (kin.length === 1 && same.length === 1) ? same : inOrder(same).flatMap(([place, one]) => (place === which + 1 ? [one] : []));
  return right.map((one): Fact[] => {
    const own = one.facts.map((fact): Fact => ({ ...fact, role, ...(fact.ofPerson ? { nth: undefined } : {}) }));
    const name = own.find(isName);
    const said = KIN[one.role];
    if (key !== "relationship" || !said || !name || own.some((fact) => fact.key === key)) return own;
    return [...own, { ...name, key, value: said[/\b(?:lien|parente|avec)\b/.test(evened(field.label)) ? 1 : 0] }];
  });
}

/** « Your address », over the first line of the page that says « Preparer's … »: of the writer, though the title nearby is the preparer's. */
export function overPreparer(wanted: Wanted[], fields: readonly Field[]): Wanted[] {
  const yours = new Set(wanted.flatMap((one) => (one.yours ? [one.field] : [])));
  // « Preparer's Information. Date », beside « Print your full name »: nothing is written there, and it says whose line it is.
  const theirs = fields.filter((field) => field.pdf && !yours.has(field) && roleOf(evened(field.label)) === "interpreter");
  const isOver = ({ field: { pdf } }: Wanted): boolean => {
    const lines = theirs.flatMap((field) => (pdf && field.pdf!.page === pdf.page ? [field.pdf!.box[1]] : []));
    return lines.length > 0 && lines.every((y) => y > pdf!.box[1] + 0.02);
  };
  return wanted.map((one) => (one.yours && one.role === "interpreter" && isOver(one) ? { ...one, role: "" } : one));
}

/**
 * « 1. Name, 1. Address », then « 2. Name, 2. Address » and « 3. … »: the people of a list. The first one may be the
 * writer, but not on a form that asks for a name in another place too.
 */
export function listed(fields: readonly Field[]): ReadonlySet<Field> {
  const lines = new Map<string, Map<string, Field>>();
  for (const field of fields) {
    const [, n, words] = /^(\d{1,2})[.)] (.+)$/.exec(field.label) ?? [];
    if (n && field.asked && !field.asked.role) lines.set(evened(words!), (lines.get(evened(words!)) ?? new Map<string, Field>()).set(n, field));
  }
  const rows = new Set([...lines.values()].filter((line) => line.size > 2).flatMap((line) => [...line.values()]));
  return fields.some((field) => field.asked && isName(field.asked) && !rows.has(field)) ? rows : new Set();
}
