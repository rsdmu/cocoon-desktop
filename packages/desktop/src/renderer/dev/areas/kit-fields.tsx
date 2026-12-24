import { useState, type ReactNode } from "react";
import { Choice, Field, FileDrop, Search, Segment } from "@cocoon/kit";
import { useLocale } from "../../client/store.js";

function Block({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "var(--ct-space-4)", alignContent: "start", minWidth: 0 }}>
      <h2 style={{ margin: 0, color: "var(--ct-ink-2)", fontSize: "var(--ct-text-s)", fontWeight: "var(--ct-weight-strong)" }}>{name}</h2>
      {children}
    </section>
  );
}

export default function KitFields() {
  const fr = useLocale() === "fr";
  const say = (en: string, french: string) => (fr ? french : en);
  const [name, setName] = useState("Camille Roy");
  const [mail, setMail] = useState("camille@");
  const [secret, setSecret] = useState("un-mot-secret");
  const [note, setNote] = useState("");
  const [tongue, setTongue] = useState("fr");
  const [on, setOn] = useState({ one: true, two: false, sync: true });
  const [side, setSide] = useState("ask");
  const [words, setWords] = useState("budget");
  const [view, setView] = useState("all");
  const [tab, setTab] = useState("chat");
  const [given, setGiven] = useState<string[]>([]);
  return (
    <main
      style={{
        display: "grid", gap: "var(--ct-space-8)", padding: "var(--ct-space-6) var(--ct-space-4)", maxWidth: 1040, margin: "0 auto",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
      }}
    >
      <Block name={say("Fields", "Champs")}>
        <Field label={say("Name", "Nom")} value={name} onChange={setName} hint={say("Shown on your documents.", "Affiché sur vos documents.")} />
        <Field label={say("Email", "Courriel")} type="email" value={mail} onChange={setMail}
          wrong={mail.includes(".") ? undefined : say("This address is not complete.", "Cette adresse n’est pas complète.")} />
        <Field label={say("Password", "Mot de passe")} type="password" value={secret} onChange={setSecret} />
        <Field label={say("Note", "Note")} as="area" value={note} onChange={setNote} placeholder={say("Write a few words", "Écrivez quelques mots")} />
        <Field label={say("Language", "Langue")} as="select" value={tongue} onChange={setTongue}
          options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]} />
      </Block>
      <Block name={say("In a panel", "Dans un panneau")}>
        <Field inline label={say("Name", "Nom")} value={name} onChange={setName} />
        <Field inline label={say("Language", "Langue")} as="select" value={tongue} onChange={setTongue}
          options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]} />
        <Field inline label={say("Width", "Largeur")} type="number" value="24" onChange={() => {}} end="cm" readOnly />
        <Field bare label={say("Title", "Titre")} value="" onChange={() => {}} placeholder={say("Title", "Titre")} />
        <Search label={say("Search documents", "Rechercher dans les documents")} value={words} onChange={setWords} found={say("3 found", "3 trouvés")} />
      </Block>
      <Block name={say("Choices", "Choix")}>
        <div>
          <Choice label={say("Keep a copy", "Garder une copie")} checked={on.one} onChange={(one) => setOn({ ...on, one })} />
          <Choice label={say("Open when ready", "Ouvrir à la fin")} hint={say("In the usual app.", "Dans l’application habituelle.")} checked={on.two} onChange={(two) => setOn({ ...on, two })} />
          <Choice label={say("Send by email", "Envoyer par courriel")} checked={false} onChange={() => {}} why={say("No mail is connected.", "Aucun courriel n’est connecté.")} />
        </div>
        <div role="radiogroup" aria-label={say("Before a change", "Avant une modification")}>
          <Choice as="radio" name="side" label={say("Ask me", "Me demander")} checked={side === "ask"} onChange={() => setSide("ask")} />
          <Choice as="radio" name="side" label={say("Do it", "Le faire")} checked={side === "do"} onChange={() => setSide("do")} />
        </div>
        <div>
          <Choice as="switch" label={say("Phone access", "Accès par téléphone")} hint={say("On your own network only.", "Sur votre réseau seulement.")} checked={on.sync} onChange={(sync) => setOn({ ...on, sync })} />
          <Choice as="switch" label={say("Updates", "Mises à jour")} checked={!on.sync} onChange={(sync) => setOn({ ...on, sync: !sync })} />
        </div>
      </Block>
      <Block name={say("Parts and files", "Parties et fichiers")}>
        <div>
          <Segment label={say("Documents", "Documents")} value={view} onChange={setView}
            items={[
              { id: "all", label: say("All", "Tous"), count: 12 },
              { id: "text", label: say("Texts", "Textes"), icon: "text-doc" },
              { id: "sheet", label: say("Spreadsheets", "Feuilles de calcul"), icon: "sheet" },
              { id: "mail", label: say("Emails", "Courriels"), why: say("No mail is connected.", "Aucun courriel n’est connecté.") },
            ]} />
        </div>
        <Segment full label={say("Look", "Apparence")} value={side} onChange={setSide}
          items={[{ id: "ask", label: say("Light", "Clair") }, { id: "do", label: say("Dark", "Sombre") }]} />
        <Segment as="tabs" label={say("Panel", "Panneau")} value={tab} onChange={setTab}
          items={[{ id: "chat", label: "Conversation" }, { id: "sources", label: "Sources", count: 3 }, { id: "past", label: say("History", "Historique") }]} />
        <FileDrop multiple accept=".pdf,.docx" label={say("Drop documents here", "Déposez vos documents ici")} hint="PDF, DOCX"
          onFiles={(files) => setGiven(files.map((file) => file.name))} />
        {given.length > 0 && <p style={{ margin: 0 }}>{given.join(", ")}</p>}
        <FileDrop busy label={say("Drop a plugin here", "Déposez un module ici")} onFiles={() => {}} />
      </Block>
    </main>
  );
}
