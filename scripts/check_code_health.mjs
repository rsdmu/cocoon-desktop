#!/usr/bin/env node
/**
 * Keeps the TypeScript of Cocoon easy to change, for people and for agents. It fails on:
 *   1. a function over 150 lines, or a file over 600;
 *   2. an import cycle;
 *   3. an import that crosses a layer the wrong way (LAYERS below);
 *   4. an exported value that nothing imports and no package offers (a type may stand as documentation).
 *
 *   node scripts/check_code_health.mjs            the whole repository
 *   node scripts/check_code_health.mjs --list     every finding, one a line, for an editor or an agent
 *
 * What was there before this check is listed with its size in scripts/code_health_baseline.json:
 * it may shrink, never grow. `--write-baseline` keeps only what still stands.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "scripts/code_health_baseline.json");
const MAX_FUNCTION = 150;
const MAX_FILE = 600;
const SKIP = /(^|\/)(node_modules|dist|out|build|staging|coverage)(\/|$)|\.d\.ts$/;
const TEST = /(\.test\.tsx?$|\/dev\/|\/testing\/|\/mock\/|\/bench\/)/;

/** From the ground up. A file imports from its own layer's folder or from the layers named here. */
const LAYERS = [
  { name: "shared", at: "packages/shared/src/", may: [] },
  { name: "kit", at: "packages/kit/src/", may: [] },
  { name: "harness", at: "packages/harness/src/", may: [] },
  { name: "gateway", at: "packages/gateway/src/", may: ["shared", "harness"] },
  { name: "client", at: "packages/desktop/src/renderer/client/", may: ["shared", "kit", "words"] },
  { name: "words", at: "packages/desktop/src/renderer/i18n/", may: ["shared", "kit", "client"] },
  { name: "app", at: "packages/desktop/src/renderer/app/", may: ["shared", "kit", "client", "words"] },
  { name: "word", at: "packages/desktop/src/renderer/word/", may: ["shared", "kit", "client", "words", "app"] },
  { name: "main", at: "packages/desktop/src/main/", may: ["shared", "gateway", "harness", "engine-packages"] },
];
const layerOf = (file) => LAYERS.find((layer) => file.startsWith(layer.at));

function* walk(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    const relative = path.relative(ROOT, full).split(path.sep).join("/");
    if (SKIP.test(relative)) continue;
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.tsx?$/.test(entry.name)) yield relative;
  }
}

/** package name → the file its source starts from. */
function packageEntries() {
  const entries = new Map();
  for (const manifest of ["shared", "kit", "harness", "gateway", "hardware", "model-manager", "model-adapters", "inference", "adapters/docx"]) {
    const file = path.join(ROOT, "packages", manifest, "package.json");
    if (!fs.existsSync(file)) continue;
    entries.set(JSON.parse(fs.readFileSync(file, "utf8")).name, `packages/${manifest}/src/index.ts`);
  }
  return entries;
}

function resolver(files, entries) {
  return (from, target) => {
    if (entries.has(target)) return entries.get(target);
    if (!target.startsWith(".")) return null;
    const base = path.posix.join(path.posix.dirname(from), target).replace(/\.jsx?$/, "");
    return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => files.has(f)) ?? null;
  };
}

const isFunction = (node) =>
  ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isAccessor(node);

const nameOfFunction = (node) =>
  node.name?.getText() ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name.getText() : "anonymous");

function readFile(file, resolve) {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const facts = { file, lines: text.split("\n").length, functions: [], imports: [], names: new Map(), exports: new Map(), stars: [] };
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
  const use = (target, name) => target && facts.names.set(`${target}#${name}`, true);

  const visit = (node) => {
    if (isFunction(node) && node.body) {
      const [start, end] = [lineOf(node.getStart()), lineOf(node.end)];
      facts.functions.push({ name: nameOfFunction(node), line: start, lines: end - start + 1 });
    }
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      const target = resolve(file, node.moduleSpecifier.text);
      const typeOnly = node.importClause?.isTypeOnly || node.isTypeOnly || false;
      if (target) facts.imports.push({ target, typeOnly, line: lineOf(node.getStart()) });
      const bound = node.importClause?.namedBindings ?? node.exportClause;
      if (node.importClause?.name) use(target, "default");
      if (bound && (ts.isNamedImports(bound) || ts.isNamedExports(bound)))
        for (const part of bound.elements) use(target, (part.propertyName ?? part.name).text);
      else if (bound || ts.isExportDeclaration(node)) use(target, "*");
      if (ts.isExportDeclaration(node) && !bound && target) facts.stars.push(target);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])) {
      const target = resolve(file, node.arguments[0].text);
      if (target) { facts.imports.push({ target, typeOnly: true, line: lineOf(node.getStart()) }); use(target, "*"); }
    }
    if (ts.canHaveModifiers(node) && node.parent === source && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
        !ts.isInterfaceDeclaration(node) && !ts.isTypeAliasDeclaration(node)) {
      const isDefault = ts.getModifiers(node).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
      const names = ts.isVariableStatement(node) ? node.declarationList.declarations.map((d) => d.name.getText()) : [isDefault ? "default" : node.name?.getText()];
      for (const name of names) if (name) facts.exports.set(name, lineOf(node.getStart()));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return facts;
}

/** Strongly connected files (Tarjan), on imports that exist at run time. */
function cycles(all) {
  const state = new Map(), stack = [], found = [];
  let clock = 0;
  const visit = (file) => {
    const mine = { index: clock, low: clock++, on: true };
    state.set(file, mine);
    stack.push(file);
    for (const { target, typeOnly } of all.get(file)?.imports ?? []) {
      if (typeOnly || !all.has(target)) continue;
      const seen = state.get(target);
      if (!seen) mine.low = Math.min(mine.low, visit(target).low);
      else if (seen.on) mine.low = Math.min(mine.low, seen.index);
    }
    if (mine.low === mine.index) {
      const group = [];
      let popped;
      do { popped = stack.pop(); state.get(popped).on = false; group.push(popped); } while (popped !== file);
      if (group.length > 1) found.push(group.sort());
    }
    return mine;
  };
  for (const file of all.keys()) if (!state.has(file)) visit(file);
  return found;
}

function findings(all, entries) {
  const out = [];
  const add = (rule, file, line, words, size = 1) => out.push({ key: `${rule} ${file} ${words}`, rule, file, line, words, size });
  const offered = new Set(entries.values());
  const used = new Set([...all.values()].flatMap((f) => [...f.names.keys()]));
  // `export *` hands a file's names on: what the entry offers, its sources offer.
  for (let grew = true; grew; ) {
    grew = false;
    for (const facts of all.values())
      for (const star of facts.stars) if (offered.has(facts.file) && !offered.has(star)) { offered.add(star); grew = true; }
  }
  for (const facts of all.values()) {
    const { file } = facts;
    if (TEST.test(file)) continue;
    if (facts.lines > MAX_FILE) add("long-file", file, 1, "file", facts.lines);
    for (const fn of facts.functions) if (fn.lines > MAX_FUNCTION) add("long-function", file, fn.line, fn.name, fn.lines);
    const layer = layerOf(file);
    for (const { target, line } of facts.imports) {
      const to = layerOf(target)?.name ?? (target.startsWith("packages/desktop/") ? null : "engine-packages");
      if (layer && to && to !== layer.name && !layer.may.includes(to)) add("layer", file, line, `${layer.name} → ${to} (${target})`);
    }
    if (offered.has(file) || /\/(main|serve|preload)\.tsx?$/.test(file)) continue;
    for (const [name, line] of facts.exports)
      if (!used.has(`${file}#${name}`) && !used.has(`${file}#*`) && !testWords.has(name)) add("unused-export", file, line, name);
  }
  for (const group of cycles(all)) add("cycle", group[0], 1, group.join(" → "));
  return out;
}

/** The tests at the root load compiled modules by name: what they name is used. */
const testWords = new Set(
  fs.readdirSync(path.join(ROOT, "tests"), { recursive: true })
    .filter((name) => name.endsWith(".mjs"))
    .flatMap((name) => fs.readFileSync(path.join(ROOT, "tests", name), "utf8").match(/[A-Za-z_$][\w$]*/g) ?? []),
);
const files = new Set(walk(path.join(ROOT, "packages")));
const entries = packageEntries();
const resolve = resolver(files, entries);
const all = new Map([...files].map((file) => [file, readFile(file, resolve)]));
const found = findings(all, entries);
const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : {};

if (process.argv.includes("--write-baseline")) {
  const kept = found.filter((f) => process.argv.includes("--all") || f.key in baseline);
  fs.writeFileSync(BASELINE, `${JSON.stringify(Object.fromEntries(kept.map((f) => [f.key, f.size]).sort()), null, 2)}\n`);
  console.log(`Baseline: ${kept.length} known findings.`);
  process.exit(0);
}
const fresh = found.filter((f) => !(f.key in baseline) || f.size > baseline[f.key]);
for (const f of process.argv.includes("--list") ? found : fresh) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.words}${f.size > 1 ? ` (${f.size} lines)` : ""}`);
console.log(`${all.size} files, ${fresh.length} new findings, ${found.length - fresh.length} known.`);
process.exit(fresh.length ? 1 : 0);
