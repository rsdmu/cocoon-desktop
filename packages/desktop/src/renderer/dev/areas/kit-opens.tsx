import { useState } from "react";
import { Button, Dialog, Field, IconButton, Menu, Panel, Popover, Toasts, ToolRail, toast, type MenuItem, type ToolRailItem } from "@cocoon/kit";
import "./kit-opens.css";

const fr = document.documentElement.lang === "fr";
const w = (en: string, french: string) => (fr ? french : en);

export default function KitOpens() {
  const [panel, setPanel] = useState<"docked" | "over" | "tabs" | null>(null);
  const [tab, setTab] = useState("checks");
  const [dialog, setDialog] = useState<"s" | "m" | "l" | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState<HTMLButtonElement | null>(null);
  const [noted, setNoted] = useState(false);
  const [bold, setBold] = useState(true);
  const [grid, setGrid] = useState(true);
  const close = () => setDialog(null);

  const items: MenuItem[] = [
    { id: "t", kind: "title", label: w("This document", "Ce document") },
    { id: "rename", label: w("Rename", "Renommer"), icon: "edit", keys: "Mod+R", onPress: () => setDialog("m") },
    { id: "grid", label: w("Show the grid", "Afficher la grille"), checked: grid, onPress: () => setGrid(!grid) },
    { id: "send", label: w("Send by email", "Envoyer par courriel"), icon: "email", why: w("Connect an account first.", "Connectez d’abord un compte."), onPress: () => undefined },
    { id: "l", kind: "line" },
    { id: "delete", label: w("Delete", "Supprimer"), icon: "delete", danger: true, onPress: () => setDialog("s") },
  ];
  const icons = ["bold", "italic", "underline", "heading", "list", "list-ordered", "quote", "table", "image", "align-left", "align-center", "align-right"] as const;
  const tools: ToolRailItem[] = icons.map((icon, index) => ({
    id: icon, icon, label: icon, pressed: icon === "bold" ? bold : undefined, line: index % 4 === 0, onPress: () => (icon === "bold" ? setBold(!bold) : toast({ text: icon })),
    why: icon === "image" ? w("Not in this kind of file.", "Pas dans ce type de fichier.") : undefined,
  }));

  return (
    <main className="kit-opens">
      <div className="kit-opens-row">
        <Button onPress={() => setPanel("docked")}>Docked panel</Button>
        <Button onPress={() => setPanel("over")}>Panel over</Button>
        <Button onPress={() => setPanel("tabs")}>Panel with tabs</Button>
        <Button onPress={() => setDialog("s")}>Question</Button>
        <Button onPress={() => setDialog("m")}>Form</Button>
        <Button onPress={() => setDialog("l")}>Viewer</Button>
        <Menu label={w("Acts", "Actions")} items={items} trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={w("Acts", "Actions")} expanded={expanded} onPress={onPress} />} />
        <Button ref={setNote} aria-expanded={noted} onPress={() => setNoted(!noted)}>Popover</Button>
      </div>
      <div className="kit-opens-row">
        <Button onPress={() => toast({ text: w("Saved in Documents.", "Enregistré dans Documents."), tone: "success" })}>Toast</Button>
        <Button onPress={() => toast({ text: w("Conversation deleted.", "Conversation supprimée."), act: { label: w("Undo", "Annuler"), onPress: () => undefined } })}>Toast act</Button>
        <Button onPress={() => toast({ text: w("The file could not be saved. The folder is read only.", "Le fichier n’a pas pu être enregistré. Le dossier est en lecture seule."), tone: "danger" })}>Toast danger</Button>
        <Button onPress={() => toast({ text: w("Two sources are old.", "Deux sources sont anciennes."), tone: "warning" })}>Toast warning</Button>
      </div>
      <ToolRail label={w("Format", "Mise en forme")} items={tools} end={<IconButton icon="help" label={w("Help", "Aide")} />} />
      <div className="kit-opens-rail"><ToolRail vertical label={w("Tools", "Outils")} items={tools} /></div>

      <Popover open={noted} onClose={() => setNoted(false)} anchor={note} label={w("Goal", "Objectif")} side="bottom-end">
        <Field label={w("Words", "Mots")} value={name} onChange={setName} />
      </Popover>
      <Panel
        open={panel !== null} onClose={() => setPanel(null)} mode={panel === "over" ? "over" : "docked"}
        title={w("Changes", "Modifications")} of={panel === "docked" ? "Rapport.docx" : undefined} count={3}
        tabs={panel === "tabs" ? [{ id: "checks", label: w("Checks", "Vérifications") }, { id: "history", label: w("History", "Historique") }] : undefined}
        tab={tab} onTab={setTab} onBack={panel === "over" ? () => setPanel("docked") : undefined}
        foot={<><Button kind="plain" onPress={() => setPanel(null)}>{w("Cancel", "Annuler")}</Button><Button kind="solid">{w("Accept all", "Tout accepter")}</Button></>}
      >
        <Field label={w("Search", "Rechercher")} value={name} onChange={setName} />
        {Array.from({ length: 9 }, (_, index) => <p key={index}>{w("The introduction is shorter and says the date first.", "L’introduction est plus courte et donne la date en premier.")}</p>)}
      </Panel>
      <Dialog
        open={dialog === "s"} onClose={close} size="s" title={w("Delete this document?", "Supprimer ce document ?")}
        acts={<><Button kind="plain" onPress={close}>{w("Cancel", "Annuler")}</Button><Button kind="danger" onPress={close}>{w("Delete", "Supprimer")}</Button></>}
      >
        <p>{w("It goes to the trash of this computer.", "Il ira dans la corbeille de cet ordinateur.")}</p>
      </Dialog>
      <Dialog
        open={dialog === "m"} onClose={close} title={w("Rename", "Renommer")}
        unsaved={name ? { question: w("Close without saving the name?", "Fermer sans enregistrer le nom ?"), leave: w("Close without saving", "Fermer sans enregistrer"), stay: w("Keep editing", "Continuer") } : null}
        acts={<><Button kind="plain" onPress={close}>{w("Cancel", "Annuler")}</Button><Button kind="solid" onPress={close}>{w("Rename", "Renommer")}</Button></>}
      >
        <Field label={w("Name", "Nom")} value={name} onChange={setName} autoFocus />
        <Menu label={w("Acts", "Actions")} items={items} trigger={({ ref, onPress }) => <Button ref={ref} onPress={onPress}>{w("In a folder", "Dans un dossier")}</Button>} />
      </Dialog>
      <Dialog open={dialog === "l"} onClose={close} size="l" title={w("Preview", "Aperçu")}>
        {Array.from({ length: 40 }, (_, index) => <p key={index}>{index + 1}. {w("A line of the document.", "Une ligne du document.")}</p>)}
      </Dialog>
      <Toasts />
    </main>
  );
}
