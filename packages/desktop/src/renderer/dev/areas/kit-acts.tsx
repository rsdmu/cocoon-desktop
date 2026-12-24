import { useState, type ReactNode } from "react";
import { Button, Icon, IconButton, ICON_NAMES, Mark, Pixels, Wordmark, KeyHint, Tooltip } from "@cocoon/kit";

const say = (en: string, fr: string) => (document.documentElement.lang === "fr" ? fr : en);

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gap: "var(--ct-space-3)" }}>
      <h2 style={{ color: "var(--ct-ink-2)", fontSize: "var(--ct-text-s)" }}>{name}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--ct-space-3)" }}>{children}</div>
    </section>
  );
}

function Saving() {
  const [state, setState] = useState<"rest" | "busy" | "done">("rest");
  const save = () => {
    setState("busy");
    setTimeout(() => setState("done"), 1500);
    setTimeout(() => setState("rest"), 3500);
  };
  return <Button kind="solid" busy={state === "busy"} done={state === "done"} past={say("Saved", "Enregistré")} onPress={save}>{say("Save", "Enregistrer")}</Button>;
}

export default function KitActs() {
  const [on, setOn] = useState(true);
  const [gone, setGone] = useState(0);
  const hold = { how: say("Hold, or press twice", "Maintenez, ou appuyez deux fois"), again: say("Press again", "Appuyez encore") };
  return (
    <main style={{ display: "grid", gap: "var(--ct-space-8)", maxWidth: 960, margin: "0 auto", padding: "var(--ct-space-6)" }}>
      <Part name={say("Mark", "Marque")}>
        <Wordmark /><Wordmark waiting /><Mark cell={3} /><Mark cell={3} waiting /><Pixels label={say("Reading", "Lecture")} />
      </Part>
      <Part name={say("Buttons", "Boutons")}>
        <Button kind="solid">{say("Send", "Envoyer")}</Button>
        <Button>{say("Open", "Ouvrir")}</Button>
        <Button kind="plain">{say("Cancel", "Annuler")}</Button>
        <Button kind="danger">{say("Delete", "Supprimer")}</Button>
        <Button icon="download">{say("Download", "Télécharger")}</Button>
        <Button size="l" kind="solid">{say("Start", "Commencer")}</Button>
        <Button href="#link">{say("A link", "Un lien")}</Button>
      </Part>
      <Part name={say("At work", "Au travail")}>
        <Saving />
        <Button busy>{say("Connecting", "Connexion")}</Button>
        <Button kind="solid" busy progress={0.6}>{say("Uploading the file", "Envoi du fichier")}</Button>
        <Button kind="danger" busy>{say("Deleting", "Suppression")}</Button>
      </Part>
      <Part name={say("Closed", "Fermé")}>
        <Button kind="solid" why={say("2 changes to settle", "2 modifications à régler")}>{say("Finish", "Terminer")}</Button>
        <Button kind="plain" why={say("Nothing chosen", "Rien de choisi")}>{say("Remove", "Retirer")}</Button>
      </Part>
      <Part name={say("Hold", "Maintenir")}>
        <Button kind="danger" hold={hold} onPress={() => setGone(gone + 1)}>{say("Forget this device", "Oublier cet appareil")}</Button>
        <Button hold={hold} onPress={() => setGone(gone + 1)}>{say("Start over", "Recommencer")}</Button>
        <output>{gone}</output>
      </Part>
      <Part name={say("Icon buttons", "Boutons à icône")}>
        <IconButton icon="undo" label={say("Undo", "Annuler")} keys="Mod+Z" data-testid="undo" />
        <IconButton icon="redo" label={say("Redo", "Rétablir")} why={say("Nothing to redo", "Rien à rétablir")} />
        <IconButton icon="bold" label={say("Bold", "Gras")} keys="Mod+B" pressed={on} onPress={() => setOn(!on)} />
        <IconButton icon="history" label={say("Changes", "Modifications")} count={3} />
        <IconButton icon="warning" label={say("Needs attention", "À vérifier")} count={12} tone="danger" />
        <IconButton icon="warning" label={say("To check", "À vérifier")} tone="warning" />
        <IconButton icon="retry" label={say("Trying again", "Nouvel essai")} busy />
        <IconButton icon="more" label={say("More", "Plus")} expanded />
        <Tooltip text={say("Only you can see this folder", "Vous seul voyez ce dossier")} side="top"><Button>{say("Private", "Privé")}</Button></Tooltip>
        <KeyHint keys="Mod+Shift+S" />
      </Part>
      <Part name={say("Full width", "Pleine largeur")}>
        <Button full kind="solid">{say("Continue", "Continuer")}</Button>
      </Part>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: "var(--ct-space-4)" }}>
        {ICON_NAMES.map((name) => (
          <span key={name} style={{ display: "grid", justifyItems: "center", gap: "var(--ct-space-1h)", color: "var(--ct-ink-2)", fontSize: "var(--ct-text-xs)" }}>
            <span style={{ display: "flex", alignItems: "center", gap: "var(--ct-space-2)", color: "var(--ct-ink)" }}><Icon name={name} /><Icon name={name} size="l" /></span>
            {name}
          </span>
        ))}
      </section>
    </main>
  );
}
