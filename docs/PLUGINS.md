# Write a plugin

A plugin is a folder with a `cocoon-plugin.json` file. It can bring commands, standing guidance, and tools served by a small program (an [MCP](https://modelcontextprotocol.io) server over stdio). A plugin with no program is only words, and that is often enough. The bundled ones in `/plugins` are examples.

```json
{
  "manifestVersion": 1,
  "id": "my-plugin",
  "name": { "en": "My plugin", "fr": "Mon module" },
  "version": "1.0.0",
  "description": { "en": "What it does.", "fr": "Ce qu’il fait." },
  "author": "Your name",
  "license": "Apache-2.0",
  "commands": [
    {
      "id": "shorten",
      "title": { "en": "Shorten", "fr": "Raccourcir" },
      "description": { "en": "Keeps the essential.", "fr": "Garde l’essentiel." },
      "prompt": { "en": "Shorten this text: {{input}}", "fr": "Raccourcis ce texte : {{input}}" },
      "appliesTo": ["text", "email"]
    }
  ],
  "mcpServers": {
    "main": {
      "command": "node",
      "args": ["${pluginDir}/server.mjs"],
      "env": { "CITY": "${setting.city}" }
    }
  },
  "settings": [{ "key": "city", "label": { "en": "City", "fr": "Ville" }, "type": "text", "required": true }],
  "permissions": { "network": [], "files": "none", "externalActions": [] }
}
```

| Field | Rule |
|---|---|
| `id` | Small letters, digits and `-`. It names the folder. |
| `appliesTo` | `text`, `sheet`, `slides`, `email`, `source` or `none` (no document open). |
| `guidance` | Optional, `{en, fr}`. Added to each request while the plugin is on. |
| `icon` | Optional. The name of an icon of Cocoon. |
| `command` | `node` (Cocoon brings it), the name of a program on the computer, or `${pluginDir}/…`. No shell. |
| `args` | May use `${pluginDir}`. |
| `env` | May use `${pluginDir}` and `${setting.key}`. The server receives only this, `PATH`, `HOME` and `LANG`, with `ELECTRON_RUN_AS_NODE` for `node` and `PYTHONDONTWRITEBYTECODE`. |
| `settings` | `text`, `secret` or `toggle`. A secret is sealed on disk and only shown as « set ». |

An unknown field is refused. The error names each place to correct.

## Install

Give Cocoon the folder or a `.zip` of it. Limits: 3,000 files, 20 MB a file, 60 MB in all. Links are refused (`node_modules/.bin`, `.git` and `.DS_Store` are left out). Nothing runs during the installation, so bring your dependencies with you.

A plugin starts off. The person reads its permissions, accepts them, then turns it on. If a new version changes the permissions, the servers or the guidance, it goes off and asks again. If only its code changed, it does not ask: install versions from people you trust.

Do not write in the plugin's own folder: if its files change after the installation, the plugin is refused until it is installed again.

## Tools

- Protocol `2025-11-25`; `2025-06-18`, `2025-03-26` and `2024-11-05` are accepted. One JSON object a line on stdout, words for people on stderr.
- A tool runs without asking only if it says `"annotations": { "readOnlyHint": true }`. Say it only when it is true. Any other tool waits for the person's approval.
- The person can turn off each tool. A tool added later that does not only read starts turned off.
- 20 seconds to start, 60 for a call. A result is cut at 100 KB. Only text is read.
- The server stops after 5 minutes without a call and starts again at the next one. Keep no state in memory.
- When its input closes, the server must exit.

## What the permissions are worth

`permissions` tells the person what the plugin says it does. **Cocoon shows it and does not enforce it.** A server is an ordinary program with the rights of the person's account: it can reach the network and read files even when it declares `none`. The same is true of `readOnlyHint`: it is the plugin's word. Install only plugins you trust.
