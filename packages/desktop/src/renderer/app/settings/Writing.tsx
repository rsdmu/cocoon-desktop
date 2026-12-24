import type { Settings } from "@cocoon/shared";
import { Field } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Group, Section } from "./Section.js";
import { Terminology } from "./Terminology.js";
import { useDraft, useSaver } from "./saving.js";

/** What Cocoon puts in what it writes: the name, the signature, the words of the house. */
export function Writing({ settings }: { settings: Settings }) {
  const t = useT(settingsWords);
  const saver = useSaver();
  const { letterhead } = settings;
  const name = useDraft(letterhead.name, (value) => void saver.save({ letterhead: { name: value, signature: signature.value } }));
  const signature = useDraft(letterhead.signature, (value) => void saver.save({ letterhead: { name: name.value, signature: value } }));

  return (
    <Section title={t("writing")} saver={saver}>
      <div className="st-form">
        <Field label={t("letterheadName")} value={name.value} onChange={name.set} onBlur={name.flush} onEnter={name.flush} autoComplete="organization" />
        <Field as="area" label={t("signature")} value={signature.value} onChange={signature.set} onBlur={signature.flush} />
      </div>
      <Group title={t("words")}>
        <Terminology terms={settings.terminology} onSave={saver.save} />
      </Group>
    </Section>
  );
}
