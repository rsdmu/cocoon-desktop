import { useState, type ReactNode } from "react";
import {
  Bar, Button, Chip, Icon, IconButton, List, Notice, PageHead, Progress, Row, SaveMark, Skeleton, State, Status, Steps,
} from "@cocoon/kit";
import { useLocale } from "../../client/store.js";
import "./kit-content.css";

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="kc-part">
      <h2>{name}</h2>
      {children}
    </section>
  );
}

/** The content parts of the kit, each with the states a screen gives it. */
export default function KitContent() {
  const fr = useLocale() === "fr";
  const say = (en: string, french: string) => (fr ? french : en);
  const [chosen, setChosen] = useState("budget");
  const [share, setShare] = useState(0.42);
  const [save, setSave] = useState<"saved" | "saving" | "failed">("failed");
  const files = [
    { id: "budget", icon: "sheet" as const, name: say("Budget 2027.xlsx", "Budget 2027.xlsx"), line: say("Edited 5 minutes ago", "Modifié il y a 5 minutes") },
    { id: "letter", icon: "text-doc" as const, name: say("Letter to the landlord.docx", "Lettre au propriétaire.docx"), line: say("Edited yesterday", "Modifiée hier") },
    { id: "talk", icon: "slides" as const, name: say("Team meeting.pptx", "Réunion d’équipe.pptx"), line: say("Edited on Monday", "Modifiée lundi") },
  ];
  const steps = [
    { id: "1", label: say("Read the document", "Lire le document"), detail: say("12 pages", "12 pages"), status: "done" as const },
    { id: "2", label: say("Write the summary", "Rédiger le résumé"), status: "running" as const },
    { id: "3", label: say("Check the figures", "Vérifier les chiffres"), status: "waiting" as const },
  ];
  const acts = (
    <>
      <IconButton icon="copy" label={say("Copy", "Copier")} />
      <IconButton icon="delete" label={say("Delete", "Supprimer")} />
    </>
  );
  return (
    <div className="kc-page">
      <PageHead title={say("Plugins", "Modules")} back={{ label: say("Settings", "Réglages"), onPress: () => undefined }} end={<Button icon="add">{say("Add a plugin", "Ajouter un module")}</Button>} />
      <Bar
        label={say("Main", "Principal")}
        title="Cocoon"
        middle={<><Button kind="quiet">{say("Home", "Accueil")}</Button><Button kind="plain">{say("Connections", "Connexions")}</Button></>}
        end={<IconButton icon="settings" label={say("Settings", "Réglages")} />}
      />
      <main className="kc-main">
        <Part name="Row, List">
          <List label={say("Recent files", "Fichiers récents")} lined>
            {files.map((file) => (
              <Row key={file.id} start={<Icon name={file.icon} />} title={file.name} line={file.line}
                chosen={chosen === file.id} onPress={() => setChosen(file.id)} acts={acts} />
            ))}
            <Row title={say("Shared folder", "Dossier partagé")} onPress={() => undefined} why={say("The folder is not on this computer.", "Le dossier n’est pas sur cet ordinateur.")} />
          </List>
          <List label={say("Permissions", "Autorisations")} lined>
            {files.map((file) => <Row key={file.id} title={file.name} line={file.line} end={<Status tone="success" label={say("Allowed", "Autorisé")} />} />)}
          </List>
        </Part>
        <Part name="Chip, Status, SaveMark">
          <div className="kc-line">
            <Chip label={say("Page 3", "Page 3")} icon="file" onPress={() => undefined} />
            <Chip label="Budget 2027.xlsx" icon="sheet" onRemove={() => undefined} removeLabel={say("Remove", "Retirer")} />
            {(["plain", "accent", "success", "warning", "danger", "info"] as const).map((tone) => <Chip key={tone} label={tone} tone={tone} />)}
          </div>
          <div className="kc-line">
            {(["plain", "work", "success", "warning", "danger", "info"] as const).map((tone) => <Status key={tone} tone={tone} label={tone} />)}
          </div>
          <div className="kc-line">
            <SaveMark state="saved" label={say("Saved", "Enregistré")} />
            <SaveMark state="saving" label={say("Saving", "Enregistrement")} />
            <SaveMark state="unsaved" label={say("Not saved yet", "Pas encore enregistré")} />
            <SaveMark state={save} label={save === "saved" ? say("Saved", "Enregistré") : say("Not saved. Try again", "Non enregistré. Réessayer")}
              onRetry={() => { setSave("saving"); setTimeout(() => setSave("saved"), 1500); }} />
          </div>
        </Part>
        <Part name="Notice">
          <Notice>{say("Files stay on this computer.", "Les fichiers restent sur cet ordinateur.")}</Notice>
          <Notice tone="info" title={say("A new version is ready", "Une nouvelle version est prête")} onClose={() => undefined} closeLabel={say("Close", "Fermer")}>{say("It installs when you quit.", "Elle s’installe quand vous quittez.")}</Notice>
          <Notice tone="warning" acts={<Button kind="quiet">{say("Review", "Réviser")}</Button>}>{say("3 changes wait for you.", "3 modifications vous attendent.")}</Notice>
          <Notice tone="danger" title={say("The file could not be opened", "Le fichier n’a pas pu être ouvert")} acts={<Button kind="quiet">{say("Try again", "Réessayer")}</Button>} onClose={() => undefined} closeLabel={say("Close", "Fermer")}>{say("Another app is using it.", "Une autre application l’utilise.")}</Notice>
          <Notice tone="success">{say("The letter is saved.", "La lettre est enregistrée.")}</Notice>
        </Part>
        <Part name="Progress, Steps">
          <Progress label={say("Downloading", "Téléchargement")} value={share} line={say("1.2 GB of 2.8 GB", "1,2 Go sur 2,8 Go")} />
          <Progress label={say("Preparing", "Préparation")} value={null} />
          <Button kind="quiet" onPress={() => setShare((now) => (now >= 1 ? 0 : Math.min(1, now + 0.1)))}>{say("Move on", "Avancer")}</Button>
          <Steps label={say("Work done", "Travail fait")} items={steps} />
          <Steps label={say("Work done", "Travail fait")} items={[...steps, { id: "4", label: say("Send the email", "Envoyer le courriel"), detail: say("No connection", "Aucune connexion"), status: "failed" }]} />
        </Part>
        <Part name="Skeleton">
          <Skeleton shape="row" label={say("Loading", "Chargement")} lines={2} />
          <Skeleton shape="text" label={say("Loading", "Chargement")} />
          <Skeleton shape="card" label={say("Loading", "Chargement")} />
        </Part>
        <Part name="State">
          <div className="kc-grid">
            <State kind="empty" title={say("No files yet", "Aucun fichier")} line={say("Open one to start.", "Ouvrez-en un pour commencer.")} acts={<Button kind="solid">{say("Open a file", "Ouvrir un fichier")}</Button>} />
            <State kind="wait" title={say("Searching", "Recherche en cours")} />
            <State kind="failed" title={say("The connection was lost", "La connexion est perdue")} line={say("Your work is kept.", "Votre travail est conservé.")} acts={<Button kind="quiet">{say("Try again", "Réessayer")}</Button>} />
          </div>
        </Part>
      </main>
    </div>
  );
}
