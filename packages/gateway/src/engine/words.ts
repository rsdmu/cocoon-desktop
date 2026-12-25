import type { Bilingual, ErrorCode, LocaleCode } from "@cocoon/shared";

/** Everything the engine says by itself. The narrow no-break space goes inside « ». */
const b = (en: string, fr: string): Bilingual => ({ en, fr: fr.replace(/« /g, "«\u202f").replace(/ »/g, "\u202f»") });

export const STEP = {
  reading: (name: string) => b(`Reading ${name}`, `Lecture de ${name}`),
  searching: (name: string) => b(`Searching ${name}`, `Recherche dans ${name}`),
  connector: (name: string) => b(`Reading from ${name}`, `Lecture depuis ${name}`),
  thinking: b("Thinking", "Réflexion"),
  writing: b("Writing", "Rédaction"),
  editing: (name: string) => b(`Preparing changes to ${name}`, `Préparation des modifications de ${name}`),
  calculating: b("Checking the formulas", "Vérification des formules"),
  tool: (name: string) => b(`Using ${name}`, `Utilisation de ${name}`),
  approval: b("Waiting for your approval", "En attente de votre accord"),
  sending: b("Sending the email", "Envoi du courriel"),
  uploading: b("Uploading the file", "Téléversement du fichier"),
};

export const ERR: Partial<Record<ErrorCode, Bilingual>> & Record<"model_missing" | "model_failed" | "internal" | "busy", Bilingual> = {
  model_missing: b(
    "The assistant is not ready on this computer yet. Prepare it in Settings, then try again.",
    "L’assistant n’est pas encore prêt sur cet ordinateur. Préparez-le dans les réglages, puis réessayez.",
  ),
  model_failed: b("The assistant stopped before the end. Try again.", "L’assistant s’est arrêté avant la fin. Réessayez."),
  internal: b("Something went wrong on this computer. Try again.", "Un problème est survenu sur cet ordinateur. Réessayez."),
  busy: b("Cocoon is still answering this request. Stop it or wait.", "Cocoon répond encore à cette demande. Arrêtez-le ou patientez."),
};

export const BAD = {
  empty: b("Write a request first.", "Écrivez d’abord une demande."),
  long: b("This request is too long. Attach the text as a file.", "Cette demande est trop longue. Joignez le texte dans un fichier."),
  shape: b("This request could not be read.", "Cette demande n’a pas pu être lue."),
  attachments: b("Attach at most 20 items.", "Joignez au plus 20 éléments."),
  phone: b("Attach this from the computer.", "Joignez cet élément depuis l’ordinateur."),
  computer: b("Do this on the computer.", "Faites-le sur l’ordinateur."),
  retry: b("There is no request to answer again.", "Il n’y a pas de demande à reprendre."),
};

type Say = (l: LocaleCode, ...args: string[]) => string;
const s = (en: (...a: string[]) => string, fr: (...a: string[]) => string): Say => (l, ...a) => {
  const pair = b(en(...a), fr(...a));
  return pair[l];
};

export const SAY = {
  wrote: s((t) => `I wrote “${t}”. It is ready to read and change.`, (t) => `J’ai rédigé « ${t} ». Le document est prêt à lire et à modifier.`),
  wroteEmail: s((t) => `I drafted the email “${t}”. Nothing is sent until you say so.`, (t) => `J’ai préparé le courriel « ${t} ». Rien n’est envoyé sans votre accord.`),
  wroteSlides: s((n, t) => `I made ${n} slides: “${t}”.`, (n, t) => `J’ai préparé ${n} diapositives : « ${t} ».`),
  wroteSheet: s((t) => `I made the sheet “${t}”. The totals are formulas.`, (t) => `J’ai préparé la feuille « ${t} ». Les totaux sont des formules.`),
  leftEmpty: s((n) => (n === "1" ? "I left one amount empty: it was not in your request or your files." : `I left ${n} amounts empty: they were not in your request or your files.`), (n) => (n === "1" ? "J’ai laissé un montant vide : il n’était ni dans votre demande ni dans vos fichiers." : `J’ai laissé ${n} montants vides : ils n’étaient ni dans votre demande ni dans vos fichiers.`)),
  proposedOne: s(() => "I propose one change. Accept or reject it.", () => "Je propose une modification. Acceptez-la ou refusez-la."),
  proposed: s((n) => `I propose ${n} changes. Accept or reject them.`, (n) => `Je propose ${n} modifications. Acceptez-les ou refusez-les.`),
  noChange: s(() => "I have no change to propose. Select the passage and tell me what to change.", () => "Je n’ai aucune modification à proposer. Sélectionnez le passage et dites-moi quoi changer."),
  badFormula: s((n) => (n === "1" ? "I left out one thing I could not check." : `I left out ${n} things I could not check.`), (n) => (n === "1" ? "J’ai écarté un élément que je n’ai pas pu vérifier." : `J’ai écarté ${n} éléments que je n’ai pas pu vérifier.`)),
  notRead: s((list) => `Not counted, because there is no number I can read: ${list}.`, (list) => `Non compté, faute d’un nombre que je peux lire : ${list}.`),
  sorted: s((area) => `I sorted the cells ${area} and nothing else.`, (area) => `J’ai trié les cellules ${area} et rien d’autre.`),
  copied: s((t) => `The tab “${t}” is a copy of the values: it does not follow the first sheet.`, (t) => `L’onglet « ${t} » est une copie des valeurs : il ne suit pas la première feuille.`),
  noColour: s(() => "Cells cannot be coloured here yet: I marked them with a word.", () => "Les cellules ne peuvent pas encore être colorées ici : je les ai marquées par un mot."),
  /** For the model, not the person. */
  wrongLines: s((t) => `These lines do not work. Write only these lines again, corrected, in the same form; leave out one that cannot be corrected:\n${t}`, (t) => `Ces lignes ne fonctionnent pas. Récrivez seulement ces lignes, corrigées, sous la même forme ; laissez de côté celle qui ne peut pas l’être :\n${t}`),
  missingCells: s((t) => `In this sheet, these cells were left empty: nobody gave the number, or the formula gives an error.\n${t}\nWrite one CELL line for each one that can be worked out from the data, as a formula, like CELL B3: =42-4. Write nothing for the others.`, (t) => `Dans cette feuille, ces cellules sont restées vides : personne n’a donné le nombre, ou la formule donne une erreur.\n${t}\nÉcrivez une ligne CELL pour chacune qui se calcule à partir des données, comme formule, par exemple CELL B3: =42-4. N’écrivez rien pour les autres.`),
  noNumbers: s(() => "I found no column of numbers to add up.", () => "Je n’ai trouvé aucune colonne de nombres à additionner."),
  leftOut: s((t) => `${t} is long: I read only the parts closest to your request.`, (t) => `${t} est long : je n’ai lu que les parties les plus proches de votre demande.`),
  leftOutEdit: s((t) => `${t} is long: I did not reach the end of it.`, (t) => `${t} est long : je ne suis pas allé jusqu’à la fin.`),
  notAllowed: s((t) => `I could not read ${t}: Cocoon does not have access to it. Give access, then ask again.`, (t) => `Je n’ai pas pu lire ${t} : Cocoon n’y a pas accès. Donnez l’accès, puis redemandez.`),
  unread: s((t) => `I could not read ${t}.`, (t) => `Je n’ai pas pu lire ${t}.`),
  connectorOff: s((t) => `I could not read ${t}: the connection is off. Turn it on in Connections.`, (t) => `Je n’ai pas pu lire ${t} : la connexion est désactivée. Activez-la dans Connexions.`),
  nothingFound: s(() => "I found nothing about this in the folders you allowed.", () => "Je n’ai rien trouvé à ce sujet dans les dossiers autorisés."),
  noFolder: s(() => "Cocoon has no folder to search yet. Allow a folder, or attach a file.", () => "Cocoon n’a encore aucun dossier où chercher. Autorisez un dossier ou joignez un fichier."),
  empty: s(() => "I have no answer to give. Say it another way, or attach the document it is about.", () => "Je n’ai pas de réponse à donner. Reformulez, ou joignez le document concerné."),
  tooLong: s(() => "This is too long to write in one go. Ask for one part at a time.", () => "C’est trop long à écrire d’un coup. Demandez une partie à la fois."),
  cut: s(() => "This stops before its end: it was too long to write in one go. Ask for the rest, or for one part at a time.", () => "Ceci s’arrête avant la fin : c’était trop long à écrire d’un coup. Demandez la suite, ou une partie à la fois."),
  stopped: s(() => "Stopped", () => "Arrêté"),
  noEmail: s(() => "There is no email to send here. Ask me to write one first.", () => "Il n’y a pas de courriel à envoyer ici. Demandez-moi d’abord d’en rédiger un."),
  noDocUpload: s(() => "There is no document to upload here. Open or write one first.", () => "Il n’y a pas de document à téléverser ici. Ouvrez-en un ou rédigez-le d’abord."),
  noRecipient: s(() => "This email has no valid address yet. Fill in “To”, then ask me again.", () => "Ce courriel n’a pas encore d’adresse valide. Remplissez « À », puis redemandez-moi."),
  sendOff: s(
    () => "Sending is off. Turn on Google Workspace or Microsoft 365 in Connections and allow it to send. Or save the email as an .eml file and open it in your mail app.",
    () => "L’envoi est désactivé. Activez Google Workspace ou Microsoft 365 dans Connexions et autorisez l’envoi. Vous pouvez aussi enregistrer le courriel en fichier .eml et l’ouvrir dans votre logiciel de messagerie.",
  ),
  uploadOff: s(
    () => "Uploading is off. Turn on Google Workspace or Microsoft 365 in Connections and allow it to add files. You can still save the document on this computer.",
    () => "Le téléversement est désactivé. Activez Google Workspace ou Microsoft 365 dans Connexions et autorisez l’ajout de fichiers. Vous pouvez toujours enregistrer le document sur cet ordinateur.",
  ),
  askSend: s((a, t) => `The email to ${a} is ready to leave with ${t}. Check it, then approve.`, (a, t) => `Le courriel à ${a} est prêt à partir avec ${t}. Vérifiez-le, puis donnez votre accord.`),
  askUpload: s((f, t) => `${f} is ready to go to ${t}. Check it, then approve.`, (f, t) => `${f} est prêt à être téléversé vers ${t}. Vérifiez, puis donnez votre accord.`),
  sent: s((a) => `Sent to ${a}.`, (a) => `Envoyé à ${a}.`),
  uploaded: s((f, t) => `${f} is now in ${t}.`, (f, t) => `${f} est maintenant dans ${t}.`),
  denied: s(() => "Nothing left this computer.", () => "Rien n’a quitté cet ordinateur."),
  expired: s(() => "The approval expired. Nothing left this computer.", () => "La demande d’accord a expiré. Rien n’a quitté cet ordinateur."),
  sendFailed: s((t) => `It was not sent. ${t}`, (t) => `L’envoi a échoué. ${t}`),
  uploadFailed: s((t) => `It was not uploaded. ${t}`, (t) => `Le téléversement a échoué. ${t}`),
};

/** Why a line of the model does not work, said to the model. */
export const LINE = {
  notGiven: s((n) => `nobody gave ${n}: write the calculation from the cells`, (n) => `personne n’a donné ${n} : écrivez le calcul à partir des cellules`),
  holdsWords: s((t) => `this cell holds “${t}”: is it the right column?`, (t) => `cette cellule contient « ${t} » : est-ce la bonne colonne ?`),
  noTest: s(() => "this condition does not calculate: write it for the first row of data, like =AND(B2=\"Late\",C2>0)", () => "cette condition ne se calcule pas : écrivez-la pour la première ligne de données, comme =AND(B2=\"En retard\",C2>0)"),
};

export const FACT = {
  from: b("From", "De"),
  to: b("To", "À"),
  cc: b("Cc", "Cc"),
  subject: b("Subject", "Objet"),
  message: b("Message", "Message"),
  file: b("File", "Fichier"),
  size: b("Size", "Taille"),
  destination: b("Destination", "Destination"),
  plugin: b("Plugin", "Module"),
  action: b("Action", "Action"),
};

export const UNTITLED = {
  document: b("New document", "Nouveau document"),
  email: b("New email", "Nouveau courriel"),
  slides: b("New presentation", "Nouvelle présentation"),
  sheet: b("New sheet", "Nouvelle feuille"),
};
