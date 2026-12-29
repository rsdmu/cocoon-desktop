import { understand, type TaskKind } from "@cocoon/harness";
import type { Plugin } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { CitationFilter } from "./citing.js";
import { fence, numberSources, rank, type Source } from "./context.js";
import { goesOn, standsAlone } from "./filesBefore.js";
import { giveAnswer, viaHarness } from "./harness.js";
import { clip, fold } from "./language.js";
import { docSource, gather, given } from "./material.js";
import { waitForYes } from "./outbound.js";
import { answered, lookBefore } from "./past.js";
import { LineProtocol, parseArgs, type Directive } from "./protocol.js";
import { askedOfModel, check, cite, generate, history, orStop, roomFor, sayNothing, system, type Run } from "./run.js";
import { orderIn, voiceOf } from "./voice.js";
import { FACT, SAY, STEP } from "./words.js";

const MAX_TOOLS = 8;
const MAX_ROUNDS = 3;
const RESULT_CHARS = 5000;

type Tool = ReturnType<Run["deps"]["plugins"]["tools"]>[number] & { plugin: Plugin | undefined };

function toolsFor(run: Run): Tool[] {
  try {
    const plugins = run.deps.plugins.list();
    const tools = run.deps.plugins.tools().map((t) => ({ ...t, plugin: plugins.find((p) => p.id === t.pluginId) }));
    if (tools.length <= MAX_TOOLS) return tools;
    const scores = rank(tools.map((t) => `${t.name.replace(/[_-]/g, " ")} ${t.description}`), run.request);
    return tools.map((tool, i) => ({ tool, score: scores[i]! })).sort((a, b) => b.score - a.score).slice(0, MAX_TOOLS).map((x) => x.tool);
  } catch {
    return [];
  }
}

const WRITING: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate", "summary", "email", "reply", "letter", "report"]);

/** A tool can only be called outside the harness. Work on words needs none, unless the person names it. */
function wantsTool(run: Run, tools: Tool[]): boolean {
  if (!tools.length) return false;
  const asked = fold(run.request);
  if (tools.some((t) => [t.pluginId, t.plugin?.manifest.name[run.locale] ?? ""].some((name) => name && asked.includes(fold(name))))) return true;
  return !WRITING.has(understand({ request: run.request, ui: run.locale, sources: [], today: "" }).kind);
}

function toolLine(tool: Tool): string {
  const properties = (tool.inputSchema.properties ?? {}) as Record<string, { type?: string }>;
  const args = Object.entries(properties).slice(0, 8).map(([key, p]) => `"${key}": ${p?.type ?? "string"}`).join(", ");
  return `- ${tool.pluginId}/${tool.name}: ${clip(tool.description.replace(/\s+/g, " "), 140)} {${args}}`;
}

/** What the person selected is read last, as one more source. */
function withSelection(run: Run, sources: Source[]): Source[] {
  const text = run.input.selection?.text.trim();
  if (!text || sources.some((s) => s.passages.some((p) => p.text.includes(text)))) return sources;
  const name = run.doc?.title ?? "selection";
  return [...sources, { name, passages: [{ text: clip(text, 3000), citation: { sourcePath: run.doc ? `doc:${run.doc.id}` : "selection", fileName: name, location: "", excerpt: clip(text, 300) } }] }];
}

/** The last question of the conversation and its answer. */
const lastWords = (run: Run): string => history(run).slice(-2).map((turn) => turn.content).join("\n");

/** A question of its own is answered as if nothing was open and nothing was said. */
function isApart(run: Run): boolean {
  const { shortcut, attachments, selection } = run.input;
  if (shortcut || attachments?.length || selection?.text.trim()) return false;
  const open = run.doc ? docSource(run.doc, run.locale).passages.map((passage) => passage.text) : [];
  return standsAlone(run.request, [...open, lastWords(run)].join("\n"));
}

export async function answer(run: Run): Promise<void> {
  const before = lookBefore(run);
  if (typeof before === "string") return run.live.note(before);
  // What was said elsewhere is answered from there: not from what is open here.
  const apart = before !== null || isApart(run);
  const about = run.doc !== null && !apart;
  const material = before ? given(run, before) : await gather(run, { doc: about, folders: run.input.shortcut === "documents" && !about && run.device.kind !== "phone" });
  if (!material.sources.length && material.problems.length) return run.live.note(material.problems.join(" "));

  const tools = toolsFor(run);
  if (!wantsTool(run, tools) || material.sources.length) {
    const sources = withSelection(run, material.sources);
    const outcome = await viaHarness(run, { sources, apart: apart || !goesOn(run.request, lastWords(run)) });
    if (outcome) {
      giveAnswer(run, before ? answered(outcome, run.request) : outcome, sources);
      if (!run.live.message.text.trim()) sayNothing(run);
      for (const sentence of material.problems) run.live.note(sentence);
      return;
    }
  }
  const past = apart ? [] : history(run);
  const picked = run.input.selection?.text.trim() ? fence("selection", clip(run.input.selection.text, 3000)) : "";
  // Told to answer from the data when there is none, a model says that the data does not hold the answer.
  const format = material.sources.length || picked ? "answer" : tools.length ? "withTools" : "talk";
  const voice = voiceOf(run, format);
  const systemText = system(run, format, voice, tools.map(toolLine));
  const numbered = numberSources(material.sources, `${run.request} ${clip(run.input.selection?.text ?? "", 300)}`, roomFor(systemText, run.request, picked, ...past.map((t) => t.content)));
  const messages = [...past, { role: "user" as const, content: orderIn(run, voice, [numbered.prompt, picked], askedOfModel(run)) }];
  const filter = new CitationFilter(numbered.passages);
  const thinking = run.live.step("think", STEP.thinking);

  for (let round = 0; ; round += 1) {
    const last = round >= MAX_ROUNDS;
    const parser = new LineProtocol(tools.length > 0 && !last);
    // The model is stopped at its first call: what it would write next would be an invented result.
    const cut = new AbortController();
    const signal = AbortSignal.any([run.signal, cut.signal]);
    let call: Extract<Directive, { act: "use" }> | null = null;
    let said = "";
    const take = (parsed: ReturnType<LineProtocol["push"]>) => {
      if (call) return;
      const words = filter.push(parsed.chat);
      if (words.trim()) run.live.mark(thinking, "done");
      said += words;
      run.live.say(words);
      const use = parsed.acts.find((a) => a.act === "use");
      if (use?.act !== "use" || last || !tools.length) return;
      call = use;
      cut.abort();
    };
    try {
      await generate(run, systemText, messages, { onDelta: (d) => take(parser.push(d)), signal });
    } catch (error) {
      check(run);
      if (!call) throw error;
    }
    if (!call) take(parser.end());
    run.live.say(filter.end());
    check(run);
    if (!call) break;
    const { tool, args } = call as Extract<Directive, { act: "use" }>;
    run.live.mark(thinking, "done");
    run.live.gap();
    const result = await useTool(run, tools, tool, args, numbered.passages.length > 0 || Boolean(picked) || round > 0);
    if (result === null) break;
    messages.push(
      { role: "assistant", content: `${said}\nUSE ${tool} ${args}`.trim() },
      { role: "user", content: orderIn(run, voice, [fence(`${tool} result`, clip(result, RESULT_CHARS))]) },
    );
  }
  run.live.mark(thinking, "done");
  cite(run, filter.used);
  if (!run.live.message.text.trim()) sayNothing(run);
  for (const sentence of material.problems) run.live.note(sentence);
  if (numbered.cut.length) run.live.note(SAY.leftOut(run.locale, numbered.cut.join(", ")));
}

/**
 * Null: the person said no, the answer ends there. A tool that reaches the network asks first
 * once files were read, even when it only reads: its arguments could carry their words away.
 */
async function useTool(run: Run, tools: Tool[], name: string, rawArgs: string, hasData: boolean): Promise<string | null> {
  const { live, locale } = run;
  const tool = tools.find((t) => fold(`${t.pluginId}/${t.name}`) === fold(name)) ?? tools.find((t) => t.name === name.split("/")[1]);
  if (!tool) return `Error: there is no tool named ${name}.`;
  const args = parseArgs(rawArgs);
  if (!args) return "Error: the arguments are not valid JSON.";
  const required = Array.isArray(tool.inputSchema.required) ? (tool.inputSchema.required as unknown[]).filter((k) => typeof k === "string" && !(k in args)) : [];
  if (required.length) return `Error: missing ${required.join(", ")}.`;
  const label = tool.plugin?.manifest.name[locale] ?? tool.pluginId;
  let approvalId: string | null = null;
  const network = tool.plugin ? tool.plugin.manifest.permissions.network.length > 0 : true;
  if (!tool.readOnly || (hasData && network)) {
    const approval = await waitForYes(run, {
      actionType: "share_file",
      connectorId: "local",
      title: `${label}: ${tool.name}`,
      summary: clip(tool.description, 300),
      targetDescription: label,
      payloadPreview: JSON.stringify(args, null, 2),
      facts: [
        { label: FACT.plugin, value: label },
        { label: FACT.action, value: tool.name },
        ...Object.entries(args).map(([key, value]) => ({ label: { en: key, fr: key }, value: typeof value === "string" ? value : JSON.stringify(value) })),
      ],
    });
    if (!approval) return null;
    approvalId = approval.id;
  }
  const step = live.step("plugin", STEP.tool(label), tool.name);
  let result: { text: string; isError: boolean };
  try {
    result = await orStop(run.signal, run.deps.plugins.call(tool.pluginId, tool.name, args, run.signal));
  } catch (error) {
    check(run);
    result = { text: error instanceof GatewayError ? error.words[locale] : "The tool failed.", isError: true };
  }
  if (approvalId) run.deps.approvals.finish(approvalId, !result.isError, clip(result.text, 500));
  live.mark(step, result.isError ? "failed" : "done");
  return result.isError ? `Error: ${result.text}` : result.text;
}
