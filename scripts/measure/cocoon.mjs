// Cocoon as a person has it: the whole of it is started, and each case is asked in a conversation of its own.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { cellText } from "../../packages/shared/dist/index.js";

const CLOSING_MS = 8_000;
const listed = promisify(execFile);

const words = (runs) => runs.map((run) => (run.bold ? `**${run.text}**` : run.text)).join("");
const lines = (rows) => rows.map((row) => row.join(" | ")).join("\n");
/** A table looks like one, and not like lines with bars in them. */
const tableText = (headers, rows) => [headers, headers.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
function blockText(block, number) {
  if (block.type === "table") return tableText(block.headers, block.rows);
  if (block.type === "image") return `[image ${block.alt}]`;
  const mark = { heading: `${"#".repeat(block.level)} `, list_item: `${"  ".repeat(block.indent ?? 0)}${block.ordered ? `${number}.` : "-"} `, quote: "> " }[block.type] ?? "";
  return mark + words(block.runs);
}
/** The lines of a list stand together, and those that the screen numbers are numbered. */
function blocksText(blocks) {
  const counts = [];
  return blocks.map((block, i) => {
    const goesOn = block.type === "list_item" && blocks[i - 1]?.type === "list_item";
    if (!goesOn) counts.length = 0;
    const deep = block.indent ?? 0;
    if (block.type === "list_item") {
      counts.length = Math.min(counts.length, deep + 1);
      counts[deep] = (counts[deep] ?? 0) + 1;
    }
    return (i ? (goesOn ? "\n" : "\n\n") : "") + blockText(block, counts[deep]);
  }).join("");
}
/** « 48,61 % », as the screen says it, and not 0.486075949367. The formula is beside it. */
const cellSaid = (cell, locale) => cellText(cell, locale).replace(/[\u00a0\u202f]/g, " ") + (cell?.formula ? ` {${cell.formula}}` : "");
const sheetText = ({ name, rows, charts = [] }, locale) =>
  [name, lines(rows.map((row) => row.map((cell) => cellSaid(cell, locale)))), ...charts.map((one) => `[${one.type} chart « ${one.title} »: ${one.labelsRange} by ${one.valuesRanges.join(", ")}]`)].join("\n");
const slideText = ({ title, bullets, bulletsRight = [], table, chart, notes }) =>
  [
    `## ${title}`, ...bullets.map((one) => `- ${one}`),
    ...(bulletsRight.length ? ["[right column]", ...bulletsRight.map((one) => `- ${one}`)] : []),
    ...(table ? [tableText(table.headers, table.rows)] : []),
    ...(chart ? [`[${chart.type} chart: ${chart.labels.join(", ")}; ${chart.series.map((one) => `${one.name} = ${one.values.join(", ")}`).join("; ")}]`] : []),
    ...(notes ? [`[speaker notes] ${notes}`] : []),
  ].join("\n");

const HEAD = { en: { to: "To: ", subject: "Subject: " }, fr: { to: "À : ", subject: "Objet : " } };

/** What a person reads in a document of any kind, on a Cocoon in this language. */
export function textOf(content, locale) {
  switch (content.kind) {
    case "text": return blocksText(content.blocks);
    case "email": return [content.email.to.length ? HEAD[locale].to + content.email.to.join(", ") : "", HEAD[locale].subject + content.email.subject, "", blocksText(content.email.blocks)].join("\n").trim();
    case "sheet": return content.sheets.map((one) => sheetText(one, locale)).join("\n\n");
    case "slides": return content.slides.map(slideText).join("\n\n");
    default: return "";
  }
}

/**
 * The engine that this Cocoon started: its port, its memory in MB, its model and the trained file it was given, if any.
 * Never while everything waits: the first PowerShell of a PC takes seconds, and Cocoon closes a connection left idle for five.
 */
export async function engineOf(parent) {
  const { stdout: list } = process.platform === "win32"
    ? await listed("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "ParentProcessId=${parent}" | ForEach-Object { "${parent} $([int]($_.WorkingSetSize/1KB)) $($_.CommandLine)" }`], { encoding: "utf8" })
    : await listed("ps", ["-axww", "-o", "ppid=,rss=,args="], { encoding: "utf8", maxBuffer: 1 << 26 });
  for (const line of list.split(/\r?\n/)) {
    const [, owner, kilobytes, args] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    const port = Number(owner) === parent && /--port"?\s+"?(\d+)/.exec(args)?.[1];
    if (port) return { port: Number(port), mb: Math.round(Number(kilobytes) / 1024), model: /\s-m\s+"?(.+?\.gguf)/.exec(args)?.[1], training: /\s--lora\s+[\\"]*(.+?\.gguf)/.exec(args)?.[1] };
  }
  return null;
}

const PAGE = "The committee met in the small hall and went over the plan for the spring. It agreed to repair the roof first, then the stairs, and to write to every member before the end of the month. ";
/** Tokens a second, by the engine's own clock: how fast it reads two pages, and how fast it writes. */
async function speedOf({ port }) {
  const res = await fetch(`http://127.0.0.1:${port}/completion`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: PAGE.repeat(25), n_predict: 64, ignore_eos: true, temperature: 0, cache_prompt: false }),
  });
  const { timings } = await res.json();
  return { reads: Math.round(timings.prompt_per_second * 10) / 10, writes: Math.round(timings.predicted_per_second * 10) / 10 };
}

/** The address that the program prints once it is open. */
const addressOf = (program) =>
  new Promise((resolve, reject) => {
    let said = "";
    program.stdout.on("data", (part) => {
      said += part;
      const line = said.split("\n").slice(0, -1).find((one) => one.startsWith("{"));
      if (line) resolve(new URL(JSON.parse(line).url));
    });
    program.once("exit", () => reject(new Error("Cocoon did not start. Build it first: npm run build")));
  });

async function connect(url) {
  const origin = url.origin;
  let token = "";
  const request = async (method, route, body) => {
    const raw = body instanceof Uint8Array;
    const headers = { Origin: origin, ...(token && { Authorization: `Bearer ${token}` }), ...(body && { "Content-Type": raw ? "application/octet-stream" : "application/json" }) };
    const res = await fetch(origin + route, { method, headers, body: raw || !body ? body : JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  const call = async (...what) => {
    const res = await request(...what);
    return res.status === 204 ? null : res.json();
  };
  token = (await call("POST", "/api/hello", { key: new URLSearchParams(url.hash.slice(1)).get("k"), kind: "browser", name: "Measure" })).token;

  const listeners = new Set();
  const events = await request("GET", "/api/events");
  void (async () => {
    const decoder = new TextDecoder();
    let held = "";
    for await (const part of events.body) {
      const frames = (held + decoder.decode(part, { stream: true })).split("\n\n");
      held = frames.pop();
      for (const frame of frames) if (frame.startsWith("data: ")) for (const listen of [...listeners]) listen(JSON.parse(frame.slice(6)));
    }
  })().catch(() => undefined); // Cocoon was closed.
  return { call, listeners };
}

/** One request, as it is typed: what came back, and when its first useful words came. */
async function say({ call, listeners }, sessionId, body, timeoutMs, locale) {
  const started = performance.now();
  const since = () => Math.round(performance.now() - started);
  let first = null, id = null, end;
  const ended = new Promise((resolve) => (end = resolve));
  // An event may come before the answer that names the message: it waits for it.
  const listen = async (event) => {
    await asked;
    const filled = event.type === "doc" && event.sessionId === sessionId && event.by.author === "cocoon" && Boolean(textOf(event.doc.content, locale).trim());
    // Useful: words in the conversation, a document with words in it, or changes to look at.
    const useful = filled || (event.type === "delta" && event.messageId === id && event.text.trim()) || (event.type === "changes" && event.sessionId === sessionId && event.changeSet.messageId === id);
    if (first === null && useful) first = since();
    if (event.type === "message" && event.message.id === id && event.message.status !== "streaming") end({ message: event.message, ms: since() });
  };
  listeners.add(listen);
  const asked = call("POST", `/api/sessions/${sessionId}/messages`, body).then(({ assistant }) => (id = assistant.id));
  await asked;
  const timer = setTimeout(async () => end({ message: await call("POST", `/api/messages/${id}/stop`), ms: timeoutMs, late: true }), timeoutMs);
  const { message, ms, late } = await ended;
  clearTimeout(timer);
  listeners.delete(listen);

  const { changeSets } = await call("GET", `/api/sessions/${sessionId}`);
  const set = changeSets.find((one) => one.id === message.changeSetId);
  if (set) await call("POST", `/api/docs/${set.docId}/changes/${set.id}`, { accept: "all" });
  // Only the document that this answer made or changed: a question about an open one is answered in the conversation.
  const doc = message.docId && (await call("GET", `/api/docs/${message.docId}`));
  return {
    // Whole at once is also a way to come. What failed before any useful word has no first words.
    ms, first: first ?? (!late && message.status === "done" ? ms : null), status: late ? "timeout" : message.status, chat: message.text, error: message.error?.message.en,
    citations: message.citations.map((one, i) => `[${i + 1}] ${one.fileName}, ${one.location}: « ${one.excerpt} »`),
    // « What changed? » is answered by a list, not by words.
    ...(message.compared && { compared: message.compared }),
    proposed: set?.changes.length ?? 0, steps: message.steps.map((step) => `${step.kind}:${step.status}`),
    doc: doc ? { kind: doc.content.kind, title: doc.title, text: textOf(doc.content, locale), ...(doc.content.kind === "sheet" && { content: doc.content }), how: set ? "changed" : "made" } : null,
  };
}

/** A letter or an email that is open before the first request. */
async function openDoc(call, sessionId, given) {
  const doc = await call("POST", `/api/sessions/${sessionId}/docs`, { kind: given.kind, title: given.title });
  const old = given.kind === "email" ? doc.content.email.blocks : doc.content.blocks;
  const blocks = given.paragraphs.map((text, i) => ({ id: `k${i + 1}`, type: "paragraph", runs: [{ text }], author: "user" }));
  const ops = [
    ...(given.subject ? [{ op: "set_email", subject: given.subject }] : []),
    ...blocks.map((block, i) => ({ op: "insert_block", afterId: blocks[i - 1]?.id ?? null, block })),
    ...old.map((block) => ({ op: "delete_block", blockId: block.id })),
  ];
  await call("POST", `/api/docs/${doc.id}/ops`, { baseRevision: doc.revision, ops });
}

/** What comes with the request: the files of the case, or its text in a file as a person would attach it. */
const filesOf = (item) =>
  item.files?.map((file) => ({ name: path.basename(file), bytes: fs.readFileSync(path.resolve(item.folder, file)) }))
  ?? (item.passages?.length ? [{ name: item.file ?? (item.ui === "fr" ? "Texte.txt" : "Text.txt"), bytes: Buffer.from(item.passages.join("\n\n")) }] : []);

/** `env` chooses the size and the trained file. Its folder is new and is deleted at the end: nothing of the person is read. */
export async function openCocoon({ repo, model, models, env, log, timeoutMs }) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-measure-"));
  if (models) fs.symlinkSync(path.resolve(models), path.join(data, "models"), "junction");
  const given = { ...process.env, ...env };
  delete given.COCOON_DATA_DIR;
  delete given.COCOON_MODEL_PATH; // It would answer in place of every size.
  const program = spawn(process.execPath, [path.join(repo, "packages/desktop/dist/main/serve.js"), "--port", "0", "--data", data, "--model", model, "--no-open", "--watch-parent"], { cwd: repo, env: given, stdio: ["ignore", "pipe", fs.openSync(log, "a")] });
  const gone = new Promise((resolve) => program.once("exit", resolve));
  const link = await connect(await addressOf(program));
  const { call } = link;
  let locale = "en";
  const talk = async (turns, attachments, prepare) => {
    const { id } = await call("POST", "/api/sessions", {});
    await prepare?.(id);
    const answers = [];
    for (const [i, text] of turns.entries()) answers.push(await say(link, id, { text, ...(!i && attachments?.length && { attachments }) }, timeoutMs, locale));
    return answers;
  };

  return {
    status: () => call("GET", "/api/model"),
    engine: () => engineOf(program.pid),
    speed: async () => speedOf(await engineOf(program.pid)),
    /** The first answer opens the model. */
    warmUp: async () => (await talk(["Bonjour, dites simplement « prêt »."]))[0],
    async ask(item) {
      await call("PATCH", "/api/settings", { locale: item.ui });
      locale = item.ui;
      // What was said on other days, each in a conversation of its own: a thing to remember, a subject to come back to.
      for (const turns of item.earlier ?? []) await talk(turns);
      const attachments = [];
      for (const { name, bytes } of filesOf(item)) attachments.push({ kind: "upload", name, uploadId: (await call("POST", `/api/uploads?name=${encodeURIComponent(name)}`, bytes)).uploadId });
      const answers = await talk(item.turns, attachments, item.doc && ((id) => openDoc(call, id, item.doc)));
      await call("DELETE", "/api/sessions");
      await call("DELETE", "/api/memory");
      return answers;
    },
    async close() {
      program.kill("SIGTERM");
      const late = setTimeout(() => program.kill("SIGKILL"), CLOSING_MS);
      await gone;
      clearTimeout(late);
      fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
