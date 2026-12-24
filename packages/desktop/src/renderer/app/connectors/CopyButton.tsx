import { useEffect, useState } from "react";
import { Button, type ButtonProps } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";

/** Copies, says so, and tells when the browser refused, so that the text can be shown. */
export function CopyButton({ text, label, kind = "quiet", onRefused }: { text: string; label: string; kind?: ButtonProps["kind"]; onRefused: () => void }) {
  const t = useT(connectorWords);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const end = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(end);
  }, [done]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
    } catch {
      onRefused();
    }
  };
  return (
    <Button kind={kind} icon="copy" done={done} past={t("copied")} onPress={() => void copy()}>
      {label}
    </Button>
  );
}
