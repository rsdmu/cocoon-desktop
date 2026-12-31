# Cocoon

Free, open-source, offline-first AI companion for office work, in English and French. Your work stands on the left, the conversation on the right. Cocoon proposes changes to letters, spreadsheets, slides and emails; you accept or refuse each one.

One interface serves four places: the desktop window, a browser on the same computer, a pane in Microsoft Word and a paired phone. The assistant runs on your computer. Nothing leaves it unless you connect an account and approve what is sent.

## Run it

You need Node 22 and, for office files and text recognition, Python 3.11.

```bash
npm ci
npm run build
python3.11 -m venv .venv && .venv/bin/pip install -e ".[dev]"   # Windows: py -3.11 -m venv .venv, then .venv\Scripts\pip
npm start          # the desktop window
npm run serve      # the same workspace in your browser
```

`npm run serve -- --model scripted` answers with prepared text, without a model, for trying and testing the interface. [docs/SETUP.md](docs/SETUP.md) covers models, offline installation and installers.

## How it is built

```
window · browser · Word pane · phone
        │  HTTP and events, on this computer
        ▼
gateway: conversations, documents, approvals, connections, plugins, devices
        ▼
local model · office adapters · text recognition · search
```

| Folder | What it holds |
|---|---|
| `packages/shared` | Types and contracts: documents, routes, changes, formulas |
| `packages/kit` | « Instrument », the interface kit: tokens and React parts |
| `packages/gateway` | The local server and its services, behind typed ports |
| `packages/desktop` | The Electron window, the browser entry and the React app |
| `packages/inference`, `model-adapters`, `model-manager`, `hardware` | The local model: choice, download, run |
| `packages/adapters`, `packages/policy` | Word, Excel, PowerPoint, PDF, email; approved folders, locks, backups |
| `plugins` | The plugins that come with Cocoon |
| `packages/website` | The public site |
| `packaging` | Installers, offline bundle, NOTICE and SBOM |
| `manifests/models.v1.json` | The models, by memory of the computer, with their checksums |

To change something, start with [AGENTS.md](AGENTS.md); it is for people too. Then: [the workspace](docs/WORKSPACE.md), [architecture](docs/ARCHITECTURE.md), [models and adapters](docs/EXTENDING.md), [contributing](docs/CONTRIBUTING.md), [measurements](docs/MODEL_EVALUATION.md), [state of the release](docs/PLAN_AND_PROGRESS.md).

## Free, and how it lasts

Every feature is included and no feature is behind a payment. Supporting the project is optional, unlocks nothing and gives no tax receipt. [Cocoon Lab](https://cocoonlab.ai/contact/) also offers paid setup and maintenance on an organization's own computers.

## Licences

Cocoon is under [Apache-2.0](LICENSE). [NOTICE](NOTICE) and [docs/sbom.cdx.json](docs/sbom.cdx.json) list what it is built on. The Geist and Outfit fonts are under the SIL Open Font License 1.1. The Word pane loads Office.js from Microsoft; Cocoon does not ship it. PDF files are read with PDFium (BSD-3-Clause) through pypdfium2.

The models keep the licence of their authors, Apache-2.0 for the three we offer. Their cards say what they are made for and their limits: [Gemma 4 E4B](https://huggingface.co/google/gemma-4-E4B-it) for Cocoon Leaf, [Inkling-2-Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini) for Cocoon Silk, [Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) for Cocoon Wing.

A fork needs its own name: see [TRADEMARKS.md](TRADEMARKS.md). Microsoft, Word, Excel and PowerPoint are trademarks of the Microsoft group of companies. Cocoon is not affiliated with or endorsed by Microsoft, Google or Apple.
