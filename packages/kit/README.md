# @cocoon/kit

The « Instrument » interface of Cocoon for React 19: tokens, about thirty parts, a few behaviours. It knows nothing of documents, conversations or the gateway, so any Cocoon product can use it.

```tsx
import "@cocoon/kit/fonts.css";
import "@cocoon/kit/tokens.css";
import "@cocoon/kit/base.css";
import { Button, Panel, toast } from "@cocoon/kit";

<Button kind="solid" busy={saving} done={saved} past="Saved" onPress={save}>Save</Button>
```

- **Tokens** (`tokens.css`): the only place where a colour, a size, a corner, a shadow or a duration is written. Light on `:root` and `.light`, dark on `.dark`. `node scripts/check_style_kit.mjs` refuses the rest.
- **Parts**: what each takes is in `props.ts`. A part never holds words: labels come from the page, in its language.
- **Behaviours**: `useLayer` (focus, Escape, page behind), `useAnchor` (place beside something), `useRoving` (arrows), `useNarrow`, `matchKeys`.

To add a part: its props in `props.ts`, `Name.tsx`, `Name.css` with classes `ct-name`, a test, one line in `index.ts`, a section in the gallery (`packages/desktop/src/renderer/dev`).

Shipped as source: the bundler of the product compiles it. The fonts are served by the product from `/fonts`.
