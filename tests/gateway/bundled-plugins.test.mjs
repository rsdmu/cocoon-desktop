// The plugins that come with Cocoon follow the rules of PluginManifest (packages/shared/src/workspace.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./_dist.mjs";

const dir = path.join(repoRoot, "plugins");
const ids = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const read = (id) => JSON.parse(readFileSync(path.join(dir, id, "cocoon-plugin.json"), "utf8"));

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KINDS = ["text", "sheet", "slides", "email", "source", "none"];
const KEYS = ["manifestVersion", "id", "name", "version", "description", "author", "license", "homepage", "icon", "commands", "guidance", "mcpServers", "settings", "permissions"];
const COMMAND_KEYS = ["id", "title", "description", "prompt", "appliesTo"];
const both = (value, where) => {
  assert.deepEqual(Object.keys(value).sort(), ["en", "fr"], where);
  for (const lang of ["en", "fr"]) assert.ok(typeof value[lang] === "string" && value[lang].trim(), `${where}.${lang}`);
  assert.notEqual(value.en, value.fr, `${where} is not translated`);
};

test("the six plugins are there", () => {
  assert.deepEqual(ids, ["calculator", "email-replies", "everyday-writing", "meetings", "municipal-quebec", "translation"]);
});

for (const id of ids) {
  test(`${id}: the manifest is valid`, () => {
    const m = read(id);
    assert.deepEqual(Object.keys(m).filter((key) => !KEYS.includes(key)), []);
    assert.equal(m.manifestVersion, 1);
    assert.equal(m.id, id);
    assert.match(m.id, ID);
    assert.match(m.version, /^\d+\.\d+\.\d+$/);
    assert.equal(m.license, "Apache-2.0");
    assert.ok(m.author);
    both(m.description, "description");
    both(m.name, "name");
    if (m.guidance) both(m.guidance, "guidance");
    assert.deepEqual(m.permissions, { network: [], files: "none", externalActions: [] });
    assert.ok(m.commands?.length || Object.keys(m.mcpServers ?? {}).length, "the plugin does nothing");

    const props = readFileSync(path.join(repoRoot, "packages/desktop/src/renderer/kit/props.ts"), "utf8");
    const icons = props.slice(props.indexOf("export type IconName"), props.indexOf("export interface IconProps"));
    assert.ok(icons.includes(`"${m.icon}"`), `unknown icon ${m.icon}`);

    const commands = m.commands ?? [];
    assert.equal(new Set(commands.map((c) => c.id)).size, commands.length, "two commands share an id");
    for (const c of commands) {
      assert.deepEqual(Object.keys(c).sort(), [...COMMAND_KEYS].sort());
      assert.match(c.id, ID);
      both(c.title, `${c.id}.title`);
      both(c.description, `${c.id}.description`);
      both(c.prompt, `${c.id}.prompt`);
      assert.ok(c.appliesTo.length && c.appliesTo.every((kind) => KINDS.includes(kind)), c.id);
    }
  });

  test(`${id}: the prompts suit a small model`, () => {
    for (const c of read(id).commands ?? []) {
      for (const lang of ["en", "fr"]) {
        const prompt = c.prompt[lang];
        assert.equal(prompt.split("{{input}}").length, 2, `${c.id}.${lang}: one place for the text`);
        assert.ok(prompt.endsWith("{{input}}"), `${c.id}.${lang}: the text comes last`);
        assert.ok(prompt.length < 1300, `${c.id}.${lang}: ${prompt.length} characters`);
        assert.match(prompt, lang === "en" ? /- Output only / : /- Donner seulement /, `${c.id}.${lang}`);
        // The placeholder of the other language would end up in the person's document.
        assert.doesNotMatch(prompt, lang === "en" ? /\[à confirmer\]/ : /\[to confirm\]/, `${c.id}.${lang}`);
      }
      assert.equal(c.prompt.en.split("\n").length, c.prompt.fr.split("\n").length, `${c.id}: the same rules in both languages`);
      assert.equal(c.prompt.en.includes("[to confirm]"), c.prompt.fr.includes("[à confirmer]"), c.id);
    }
  });

  test(`${id}: the French follows the usage of Québec`, () => {
    const m = read(id);
    const texts = [m.name, m.description, m.guidance, ...(m.commands ?? []).flatMap((c) => [c.title, c.description, c.prompt])].filter(Boolean).map((t) => t.fr);
    for (const text of texts) {
      assert.doesNotMatch(text, /« | »| :/, "a plain space where a no-break space is needed");
      assert.doesNotMatch(text, /\b(e-?mail|mail|week-end|parking|clavardage)\b/i);
    }
  });

  test(`${id}: its servers are inside its folder`, () => {
    for (const server of Object.values(read(id).mcpServers ?? {})) {
      assert.equal(server.command, "node");
      assert.ok(existsSync(path.join(dir, id, server.args[0])));
      for (const file of readdirSync(path.join(dir, id)).filter((name) => name.endsWith(".mjs"))) {
        const code = readFileSync(path.join(dir, id, file), "utf8");
        assert.doesNotMatch(code, /\beval\b|new Function|node:|fetch\(/, `${file}: no code run from text, no file, no network`);
        for (const [, from] of code.matchAll(/from "([^"]+)"/g)) assert.match(from, /^\.\//, `${file} imports ${from}`);
      }
    }
  });
}

test("municipal prompts never invent an article number", () => {
  const { commands, guidance } = read("municipal-quebec");
  assert.match(guidance.fr, /ne jamais inventer/);
  for (const id of ["citizen-reply", "public-notice", "compare-bylaws"]) {
    const { prompt } = commands.find((c) => c.id === id);
    assert.match(prompt.en, /only if its number is given|Never invent one/);
    assert.match(prompt.fr, /seulement si son numéro est fourni|Ne jamais en inventer/);
  }
});
