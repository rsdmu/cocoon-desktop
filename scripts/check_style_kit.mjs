#!/usr/bin/env node
/**
 * The interface writes no style value of its own: colours, sizes of type and shadows come from
 * kit/tokens.css. This fails on a written colour, a font size in px, a shadow without a token,
 * a `--ct-` name that tokens.css does not define, and one that it defines twice in one block. There is no list of exceptions.
 *
 *   node scripts/check_style_kit.mjs [folder of the renderer]
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const renderer = path.resolve(process.argv[2] ?? path.join(repo, "packages/desktop/src/renderer"));
const kit = path.join(repo, "packages/kit/src");
const tokensFile = path.join(kit, "tokens.css");

/** Blanks comments and keeps every line where it was. `//` is one in a .tsx only, not in an address. */
function withoutComments(text, isCss) {
  const blank = (found) => found.replace(/[^\n]/g, " ");
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return isCss ? plain : plain.replace(/(^|[\s;{}(),])\/\/[^\n]*/g, blank);
}

const HEX = "#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\\w-])";
const COLOUR_CALL = "\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(\\s*(?:from\\b|[\\d.]|var\\(|srgb|display-p3)";
const free = /^(?:none|inherit|initial|unset|revert|0)$/;
const holdsToken = (value) => free.test(value.replace("!important", "").trim()) || value.includes("var(--ct-");

const CSS_RULES = [
  // A colour is a value: after « : », a space, a comma or a parenthesis, never the name of an id.
  { say: "a written colour", find: new RegExp(`(?<=[:,(\\s])(?<!url\\()${HEX}(?=[^{}]*[;}])|${COLOUR_CALL}`, "gi") },
  { say: "a font size in px", find: /(?<![\w-])font(?:-size)?\s*:[^;}]*?[\d.]+px/gi },
  { say: "a shadow without a token", find: /(?<![\w-])(?:-webkit-)?box-shadow\s*:([^;}]*)/gi, unless: (found) => holdsToken(found[1]) },
];
const TSX_RULES = [
  { say: "a written colour", find: new RegExp(`(?<=["'\`:,(\\s])${HEX}|${COLOUR_CALL}`, "gi") },
  { say: "a font size in px", find: /\bfontSize["']?\s*[:=]\s*\{?\s*(?:[\d.]+|["'`][^"'`]*\dpx)|font-size\s*:\s*[^;"'`]*\dpx/g },
  { say: "a shadow without a token", find: /\bboxShadow["']?\s*:\s*(["'`])(.*?)\1/g, unless: (found) => holdsToken(found[2]) },
];

function filesOf(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesOf(full);
    return /\.(?:css|tsx)$/.test(entry.name) && full !== tokensFile ? [full] : [];
  });
}

const namesOf = (text) => [...text.matchAll(/(--ct-[\w-]+)\s*:/g)].map((found) => found[1]);
const written = withoutComments(readFileSync(tokensFile, "utf8"), true);
const tokens = new Set(namesOf(written));

const wrong = [];
for (const [block] of written.matchAll(/\{[^{}]*\}/g)) {
  const twice = namesOf(block).filter((name, at, all) => all.indexOf(name) !== at);
  for (const name of twice) wrong.push(`${path.relative(process.cwd(), tokensFile)}  a token written twice: ${name}`);
}
const files = [kit, renderer].flatMap(filesOf);
for (const file of files) {
  const isCss = file.endsWith(".css");
  const text = withoutComments(readFileSync(file, "utf8"), isCss);
  const tell = (at, say, what) => {
    const line = text.slice(0, at).split("\n").length;
    wrong.push(`${path.relative(process.cwd(), file)}:${line}  ${say}: ${what.trim().replace(/\s+/g, " ").slice(0, 80)}`);
  };
  for (const rule of isCss ? CSS_RULES : TSX_RULES) {
    for (const found of text.matchAll(rule.find)) if (!rule.unless?.(found)) tell(found.index, rule.say, found[0]);
  }
  for (const found of text.matchAll(/(?<![\w-])--ct-[\w-]*(\$\{)?/g)) {
    // `--ct-${tone}`: at least one token must begin that way.
    const known = found[1]
      ? [...tokens].some((name) => name.startsWith(found[0].slice(0, -2)))
      : tokens.has(found[0]);
    if (!known) tell(found.index, "a token that tokens.css does not define", found[0]);
  }
}

if (wrong.length) {
  console.error(`${wrong.join("\n")}\n\n${wrong.length} to fix. Use a token of packages/kit/src/tokens.css, or add one there with its role.`);
  process.exit(1);
}
console.log(`Style kit: ${files.length} files, ${tokens.size} tokens, nothing written by hand.`);
