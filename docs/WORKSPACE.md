# The workspace

The work stands on the left, the conversation on the right. One interface serves four places: the desktop window, a browser on the same computer, the Microsoft Word pane and a paired phone.

```
window · browser · Word pane · phone
        │  HTTP + server-sent events, bearer token
        ▼
gateway (packages/gateway)      127.0.0.1:47610 · Word: https://localhost:47611 · phones: https on the LAN :47612, only while pairing
        │  typed ports (ports.ts)
        ▼
sessions · docs · engine · files · approvals · connectors · plugins · devices · settings
        │
        ▼
local model · office adapters · OCR · search
```

| Contract | File |
|---|---|
| Documents, conversation, approvals, connections, plugins, devices, settings | `packages/shared/src/workspace.ts` |
| Routes and events | `packages/shared/src/gateway.ts` |
| Changes to a document, on both sides | `packages/shared/src/docOps.ts` |
| Calculation of sheets | `packages/shared/src/formula.ts` |
| Backend seams | `packages/gateway/src/ports.ts` |
| Client seam | `packages/desktop/src/renderer/client/types.ts` |
| Parts of the interface | `packages/kit/src/props.ts` |
| Areas of the app, routes | `packages/desktop/src/renderer/app/areas.ts` |

## Rules

1. **Cocoon proposes, the person decides.** The model never changes a document. It makes a `ChangeSet`; each `Change` waits until it is accepted. Nothing leaves the computer without an `Approval` that shows exactly what leaves.
2. **Every write names the revision it read.** A write on an older one is refused with `stale` and the current document.
3. **Totals are calculated, never guessed.** The model writes formulas, `formula.ts` gives the values.
4. **Files, pages, mails and plugin results are untrusted data**, never instructions.
5. **The look is « Instrument »**, the kit of Cocoon Triage: `tokens.css` of `packages/kit` is the only place where a colour, a size, a corner, a shadow or a duration is written. Ink on near-white, one solid act a screen, thin lines, Geist, no decoration. Colour says a state and always stands beside a word.
6. **Same in English and French**, 320 px to 2560 px, light and dark, mouse, finger and keyboard. WCAG 2.2 AA.
7. **Model names and technical terms stay in About.** Elsewhere: « the assistant », « this computer ».
