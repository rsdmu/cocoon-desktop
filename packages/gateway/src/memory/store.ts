import { createHash } from "node:crypto";
import { newId, type ChatMessage, type MemoryLine, type MemoryTold, type Settings } from "@cocoon/shared";
import { GatewayError, type Bus, type MemoryPort, type SessionsPort, type SettingsPort, type Vault } from "../ports.js";
import { fold, keywords } from "../engine/language.js";
import { lastingIn, LONGEST } from "./asked.js";
import { factsFor, saysAgain, standingIn } from "./choice.js";
import { isSecret } from "./secrets.js";
import { isOnWriting } from "./ways.js";
import { fill, giveBack, isFilled, standsIn, writingIn, type Before } from "./writing.js";

const RECORD = "app/memory";
/** Far more than a person reads. The oldest is never taken away for it: the new one is refused. */
const MOST = 2000;
const MOST_BEFORE = 200;
const MOST_OFFERED = 1000;
/** Of the facts and of the lines on how to write: the model has room for eight. */
const FACTS = 16;
const HOW = 16;

interface Line extends MemoryLine {
  /** The line that took the place of this one: « Undo » there gives this one back. */
  replacedBy?: string;
}
interface Stored {
  version: 1;
  lines: Line[];
  /** What the settings held before. */
  before: Before[];
  /** What was offered once, as a mark that tells nothing of the words. */
  offered: string[];
}

const isText = (value: unknown): value is string => typeof value === "string";
const isLine = (value: unknown): value is Line => typeof value === "object" && value !== null && isText((value as Line).id) && isText((value as Line).text) && isText((value as Line).createdAt);

function read(vault: Vault): Stored {
  const saved = vault.read<Partial<Stored>>(RECORD);
  return { version: 1, lines: Array.isArray(saved?.lines) ? saved.lines.filter(isLine) : [], before: Array.isArray(saved?.before) ? saved.before : [], offered: Array.isArray(saved?.offered) ? saved.offered.filter(isText) : [] };
}

const REFUSED = {
  gone: { en: "This is no longer in the memory.", fr: "Ceci n’est plus dans la mémoire." },
  empty: { en: "Write what to remember, in one sentence or two.", fr: "Écrivez ce qu’il faut retenir, en une phrase ou deux." },
  secret: { en: "A password, a card, a bank account or a social insurance number is never kept in the memory.", fr: "Un mot de passe, une carte, un compte bancaire ou un numéro d’assurance sociale n’est jamais gardé dans la mémoire." },
  shut: { en: "Nothing is kept: the memory is off, or this conversation is without it.", fr: "Rien n’est retenu : la mémoire est désactivée, ou cette conversation est sans mémoire." },
  signature: { en: "I cannot tell which words of your signature are the name, so it stays as it is. Change it in the settings, under “Writing”.", fr: "Je ne peux pas dire quels mots de votre signature sont le nom : elle reste donc comme elle est. Changez-la dans les réglages, sous « Rédaction »." },
  full: { en: "The memory is full. Delete what no longer serves, in the settings.", fr: "La mémoire est pleine. Supprimez ce qui ne sert plus, dans les réglages." },
};

/** « My old address »: the line says « my address ». */
const AS_IT_WAS = new Set(keywords("old former previous ancien ancienne vieux vieille precedent precedente"));

const shown = ({ replacedBy: _by, ...line }: Line): MemoryLine => line;
const newestFirst = (a: Line, b: Line): number => Number(!!a.replacedAt) - Number(!!b.replacedAt) || b.createdAt.localeCompare(a.createdAt);

function clean(text: string): string {
  const line = text.normalize("NFC").replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim().slice(0, LONGEST);
  if (!line) throw new GatewayError("bad_request", REFUSED.empty);
  if (isSecret(line)) throw new GatewayError("bad_request", REFUSED.secret);
  return line;
}
/** `back`: what this line took the place of has its own again. */
const without = (lines: readonly Line[], id: string, back: boolean): Line[] =>
  lines.filter((line) => line.id !== id).map((line) => {
    if (!back || line.replacedBy !== id) return line;
    const { replacedAt: _at, replacedBy: _by, ...same } = line;
    return same;
  });
/** « My old address »: the lines that were replaced, when there are some. */
function speakingOf(said: string, lines: readonly Line[]): Line[] {
  const all = keywords(said);
  const wanted = all.filter((word) => !AS_IT_WAS.has(word));
  if (!wanted.length) return [];
  const speak = lines.filter(({ text }) => {
    const own = new Set(keywords(text));
    return wanted.every((word) => own.has(word));
  });
  // « Forget that the gym is closed », beside « The gym near work is closed on Sundays »: that very line.
  const itself = speak.filter(({ text }) => new Set(keywords(text)).size === new Set(wanted).size);
  if (itself.length === 1 && !itself[0]!.replacedAt) return itself;
  const replaced = speak.filter((line) => line.replacedAt);
  return wanted.length < all.length && replaced.length ? replaced : speak.filter((line) => !line.replacedAt);
}

/** What was remembered outlives its conversation; the title of that conversation does not. */
const untitled = (lines: readonly Line[], isGone: (sessionId: string) => boolean): Line[] =>
  lines.map(({ session, ...line }) => (session && !isGone(session.id) ? { ...line, session } : line));

/** As it was written; without the titles of conversations that were deleted before titles went with them. */
function readFor(vault: Vault, there: Set<string>): Stored {
  const saved = read(vault);
  const isGone = (id: string): boolean => !there.has(id);
  if (!saved.lines.some(({ session }) => session && isGone(session.id))) return saved;
  const next = { ...saved, lines: untitled(saved.lines, isGone) };
  vault.write(RECORD, next);
  return next;
}

/** What the person asked to remember, sealed in the vault with their conversations. */
export function createMemory({ vault, bus, settings, sessions }: { vault: Vault; bus?: Bus; settings: SettingsPort; sessions: Pick<SessionsPort, "get" | "list" | "remembers" | "getMessage" | "putMessage"> }): MemoryPort {
  let kept = readFor(vault, new Set(sessions.list().map(({ id }) => id)));
  const save = (next: Stored): void => {
    vault.write(RECORD, next);
    kept = next;
  };
  const find = (id: string): Line => {
    const line = kept.lines.find((one) => one.id === id);
    if (!line) throw new GatewayError("not_found", REFUSED.gone);
    return line;
  };
  bus?.on((event) => {
    if (event.type === "session_deleted" && kept.lines.some(({ session }) => session?.id === event.sessionId)) save({ ...kept, lines: untitled(kept.lines, (id) => id === event.sessionId) });
  });

  const now = (): Line[] => kept.lines.filter((line) => !line.replacedAt).sort(newestFirst);

  function keepInSettings(text: string, values: Settings): { id: string; text: string; where: "writing" } | null {
    const writing = writingIn(text, values.letterhead.signature);
    if (!writing) return null;
    if (writing === "unsure") throw new GatewayError("bad_request", REFUSED.signature);
    const { patch, former } = fill(values, writing);
    settings.patch(patch);
    const id = newId("mw");
    save({ ...kept, before: [...kept.before, { id, writing, former }].slice(-MOST_BEFORE) });
    return { id, text, where: "writing" };
  }

  const open: MemoryPort["open"] = ({ sessionId, device }) => {
    const { useMemory, memoryOnPhone } = settings.get();
    const isPhone = device.kind === "phone" || device.scope.sessionId !== null || device.scope.docId !== null;
    if (isPhone && !(useMemory && memoryOnPhone && device.scope.canEdit && device.scope.memory)) return "phone";
    if (!sessions.remembers(sessionId)) return "without";
    return useMemory ? "open" : "off";
  };

  function keep({ text, session }: Parameters<MemoryPort["keep"]>[0]): ReturnType<MemoryPort["keep"]> {
    const line = clean(text);
    const writing = keepInSettings(line, settings.get());
    if (writing) return writing;
    const lines = now();
    const same = lines.find((one) => saysAgain(line, one.text) === "same");
    if (same) return { id: same.id, text: same.text, where: "memory" };
    const replaces = lines.filter((one) => saysAgain(line, one.text) === "other").map(({ id }) => id);
    if (kept.lines.length >= MOST) throw new GatewayError("bad_request", REFUSED.full);
    const at = new Date().toISOString();
    const made: Line = { id: newId("mem"), text: line, createdAt: at, ...(session ? { session } : {}) };
    save({ ...kept, lines: [...kept.lines.map((one) => (replaces.includes(one.id) ? { ...one, replacedAt: at, replacedBy: made.id } : one)), made] });
    return { id: made.id, text: line, where: "memory" };
  }

  function takeBack(id: string): void {
    const before = kept.before.find((one) => one.id === id);
    const patch = before && giveBack(settings.get(), before);
    if (patch) settings.patch(patch);
    if (before || kept.lines.some((line) => line.id === id)) save({ ...kept, lines: without(kept.lines, id, true), before: kept.before.filter((one) => one !== before) });
  }

  /** A line that was deleted, as it was; and what was said since holds. */
  function putBack(line: Line): void {
    if (kept.lines.some(({ id }) => id === line.id)) return;
    if (kept.lines.length >= MOST) throw new GatewayError("bad_request", REFUSED.full);
    const since = line.replacedAt ? undefined : now().find(({ text }) => saysAgain(text, line.text));
    if (since && saysAgain(since.text, line.text) === "same") return;
    save({ ...kept, lines: [...kept.lines, since ? { ...line, replacedAt: since.createdAt, replacedBy: since.id } : line] });
  }

  /** Writes what became of it under the message, and gives the message back. */
  function tell(message: ChatMessage, news: MemoryTold): ChatMessage {
    const next = { ...message, ...news };
    sessions.putMessage(next);
    return next;
  }

  return {
    open,
    keep,

    about({ request, writes, just, ...who }) {
      if (open(who) !== "open") return [];
      const lines = now().filter(({ id }) => !just.includes(id)).map(({ text }) => text);
      const how = writes ? lines.filter(isOnWriting).slice(0, HOW) : [];
      const facts = factsFor(request, lines.filter((line) => !isOnWriting(line)), writes).slice(0, FACTS);
      // Room for both: a memory full of ways to write leaves no fact out, nor the other way round.
      return [...now().filter(({ id }) => just.includes(id)).map(({ text }) => text), ...facts.slice(0, 5), ...how.slice(0, 3), ...facts.slice(5), ...how.slice(3)];
    },

    standing: ({ told, written, given }) => {
      const stands = new Set(standingIn(told, written, given));
      return now().filter(({ text }) => stands.has(text)).map(({ id, text, createdAt }) => ({ id, text, createdAt }));
    },

    matching: (said) => speakingOf(said, [...kept.lines].sort(newestFirst)).map(shown),

    isInSettings: (said) => standsIn(settings.get(), said),

    mayOffer(words) {
      const mark = createHash("sha256").update(fold(words)).digest("hex").slice(0, 16);
      const writing = writingIn(words, settings.get().letterhead.signature);
      if (writing === "unsure") return false;
      if (kept.offered.includes(mark) || (writing ? isFilled(settings.get(), writing) : !isOnWriting(words)) || kept.lines.some(({ text }) => saysAgain(words, text) === "same")) return false;
      save({ ...kept, offered: [...kept.offered, mark].slice(-MOST_OFFERED) });
      return true;
    },

    undo(messageId) {
      const message = sessions.getMessage(messageId);
      const { remembered, forgotten } = message;
      if (remembered && !remembered.undone) {
        takeBack(remembered.id);
        return tell(message, { remembered: { ...remembered, undone: true } });
      }
      if (!forgotten || forgotten.undone) return message;
      putBack(forgotten);
      return tell(message, { forgotten: { ...forgotten, undone: true } });
    },

    answer(messageId, answer) {
      const message = sessions.getMessage(messageId);
      const { offer, sessionId } = message;
      if (!offer || offer.answer) return message;
      if (answer === "no") return tell(message, { offer: { ...offer, answer } });
      if (!sessions.remembers(sessionId) || !settings.get().useMemory) throw new GatewayError("bad_request", REFUSED.shut);
      // The words are read again where the person typed them.
      const { title, messages } = sessions.get(sessionId);
      const words = lastingIn(messages.slice(0, messages.findIndex(({ id }) => id === messageId)).findLast(({ role }) => role === "user")?.text ?? "");
      if (!words) throw new GatewayError("not_found", REFUSED.gone);
      return tell(message, { offer: { ...offer, answer }, remembered: keep({ text: words, session: { id: sessionId, title } }) });
    },

    list: () => [...kept.lines].sort(newestFirst).map(shown),

    change(id, text) {
      const line = find(id);
      const next = { ...line, text: clean(text) };
      save({ ...kept, lines: kept.lines.map((one) => (one === line ? next : one)) });
      return shown(next);
    },

    remove(id) {
      const line = find(id);
      save({ ...kept, lines: without(kept.lines, id, false) });
      return line;
    },

    clear: () => save({ version: 1, lines: [], before: [], offered: [] }),

    isSecret,
  };
}
