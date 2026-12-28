# AI transparency

What Cocoon tells people about AI, why, and what is still to build. Sources: [SOURCES.md](SOURCES.md). Not legal advice; a jurist should confirm it before a promoted release in the European Union.

## Roles

| Who | Role in the EU AI Act |
|---|---|
| Cocoon Lab | Provider of an AI system, if Cocoon is placed on the EU market. Supply may be free and still count when it is part of a commercial activity. We plan as if it counts |
| The makers of the models | Providers of the models |
| An organization or professional who uses Cocoon | Deployer |
| A person who uses it for private life | Outside the deployer's duties |

The open-source exception (article 2(12)) does **not** cover article 50.

## Duties and state

| Rule | What it asks | State |
|---|---|---|
| Art. 50(1), from 2 August 2026 | Tell people, at the first interaction at the latest, that they deal with an AI | **To place**: `aiLine`, below |
| Art. 50(2), from 2 August 2026; 2 December 2026 for systems already on the market | Machine-readable, detectable marking of generated text. Standard editing (grammar, layout) is excepted; a summary is not | **Not built.** Files carry no mark |
| Art. 50(4) | The deployer discloses AI text published on matters of public interest, unless a person reviewed it and someone holds editorial responsibility | Said in « Using Cocoon » |
| Canada, voluntary code (2023) | Publish capabilities and limits; identify AI systems that could pass for a person | Not signed. Limits are in « Using Cocoon » |
| Policies of the makers of Inkling-2-Mini and Muse Glimmer | Products disclose the known limits and dangers, and that it is an AI where the law requires it | Said in « Using Cocoon »; `aiLine` puts it in the app |
| Québec, automated decisions (private sector Act 12.1; Access Act 65.2) | Inform a person when a decision about them is fully automated | Cocoon decides nothing about a person; « Using Cocoon » asks for a human decision |

## The one line in the app

Once per conversation, at its head: seen before the first answer, then it scrolls away. Never on each message.

- `packages/desktop/src/renderer/i18n/chat.ts`, key `aiLine`
  - EN: `Cocoon is an AI assistant. Check names and figures before you send.`
  - FR: `Cocoon est un assistant d’IA. Vérifiez les noms et les chiffres avant d’envoyer.`
- `packages/desktop/src/renderer/app/chat/Thread.tsx`, first child of `.ch-log`, before the list or the empty state: `<p className="ch-ai">{t("aiLine")}</p>`
- `Thread.css`: `.ch-ai`, caption size, `--ct-ink-2`

In Settings, About, two links beside « Source »: `docs/legal/TERMS.{en,fr}.md` (EN `Using Cocoon`, FR `Utiliser Cocoon`) and the accessibility page of the website.

## Marking of files

Proposed, in `packages/desktop/src/main/services/files/make.ts`, where every format passes:

- When a part of the work has the author `cocoon`, write one property, `DigitalSourceType` = `http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia`: custom property in Word, Excel and PowerPoint files, metadata in PDF, header in e-mail files. No personal information, nothing in the visible text.
- Tell the person where they save, and keep other properties of the file.
- `.txt`, `.md` and `.csv` have no place for it, and copied text loses it.
- Metadata alone may not be enough: the EU code of practice (voluntary) is reported to expect two layers of marking and a way to detect them.

Once built, change the sentence « Files saved by Cocoon carry no notice that AI helped » in both versions of `TERMS` and in `terms.html`.
