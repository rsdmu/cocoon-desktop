import type { Plugin } from "@cocoon/shared";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Button, Dialog } from "@cocoon/kit";
import { More } from "../extensions/May.js";
import { Declares, Exactly, Guidance } from "./Declares.js";
import { freshSince, runsProgram } from "./facts.js";

interface ReviewProps {
  plugin: Plugin | null;
  busy: boolean;
  onAllow: (plugin: Plugin) => void;
  onClose: () => void;
}

/** One honest question before the first use and after each change: this is what it may do, yes or no. */
export function Review({ plugin, busy, onAllow, onClose }: ReviewProps) {
  const t = useT(pluginWords);
  const say = useSay();
  if (!plugin) return null;
  const { manifest, previous } = plugin;
  const held = runsProgram(manifest);
  const fresh = previous && freshSince(previous, manifest);
  const { author } = manifest;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(previous ? "review_title_changed" : "review_title", { name: say(manifest.name) })}
      data-testid="plugin-review"
      acts={
        <>
          <Button kind="plain" onPress={onClose}>{t("not_now")}</Button>
          <Button
            kind="solid"
            busy={busy}
            hold={held ? { how: t("hold_how"), again: t("hold_again") } : undefined}
            onPress={() => onAllow(plugin)}
            data-testid="plugin-allow"
          >
            {t("allow")}
          </Button>
        </>
      }
    >
      <div className="ex-stack">
        {fresh ? (
          <section className="ex-part pg-fresh" data-testid="plugin-fresh">
            <h3>{t("fresh_title")}</h3>
            <Declares manifest={manifest} only={fresh} />
            {fresh.guidance && manifest.guidance ? <Guidance text={manifest.guidance} /> : null}
          </section>
        ) : (
          <>
            <p>{say(manifest.description)}</p>
            <Declares manifest={manifest} />
          </>
        )}
        <p className="ex-quiet">
          {t(plugin.source === "bundled" ? "maker_bundled" : "maker_installed", { author })}
          {held ? ` ${t("honest")}` : null}
        </p>
        <More>
          {fresh ? <Declares manifest={manifest} /> : null}
          <Exactly plugin={plugin} />
        </More>
      </div>
    </Dialog>
  );
}
