import { MOST_ATTACHMENTS, type Bilingual, type ErrorCode, type LocaleCode } from "@cocoon/shared";

/** Everything the engine says by itself. The narrow no-break space goes inside « ». */
const b = (en: string, fr: string): Bilingual => ({ en, fr: fr.replace(/« /g, "«\u202f").replace(/ »/g, "\u202f»") });

export const STEP = {
  reading: (name: string) => b(`Reading ${name}`, `Lecture de ${name}`),
  searching: (name: string) => b(`Searching ${name}`, `Recherche dans ${name}`),
  connector: (name: string) => b(`Reading from ${name}`, `Lecture depuis ${name}`),
  thinking: b("Thinking", "Réflexion"),
  writing: b("Writing", "Rédaction"),
  back: b("Bringing the assistant back. It was put away while you recorded.", "L’assistant revient. Il était rangé pendant que vous enregistriez."),
  editing: (name: string) => b(`Preparing changes to ${name}`, `Préparation des modifications de ${name}`),
  filling: (name: string) => b(`Looking for the answers of ${name}`, `Recherche des réponses de ${name}`),
  comparing: b("Comparing the two versions", "Comparaison des deux versions"),
  calculating: b("Checking the formulas", "Vérification des formules"),
  tool: (name: string) => b(`Using ${name}`, `Utilisation de ${name}`),
  approval: b("Waiting for your approval", "En attente de votre accord"),
  memory: b("Followed your memory", "Mémoire suivie"),
  before: b("Looking in your past conversations", "Recherche dans vos conversations passées"),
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
  attachments: b(`Attach at most ${MOST_ATTACHMENTS} items.`, `Joignez au plus ${MOST_ATTACHMENTS} éléments.`),
  phone: b("Attach this from the computer.", "Joignez cet élément depuis l’ordinateur."),
  computer: b("Do this on the computer.", "Faites-le sur l’ordinateur."),
  meeting: b("Finish the meeting first, then ask for its notes.", "Terminez d’abord la réunion, puis demandez ses notes."),
  retry: b("There is no request to answer again.", "Il n’y a pas de demande à reprendre."),
  changes: b("This can no longer be made into a change. Ask again.", "Cette demande ne peut plus devenir une modification. Demandez de nouveau."),
};

type Say = (l: LocaleCode, ...args: string[]) => string;
const s = (en: (...a: string[]) => string, fr: (...a: string[]) => string): Say => (l, ...a) => {
  const pair = b(en(...a), fr(...a));
  return pair[l];
};

export const SAY = {
  wrote: s((t) => `I wrote “${t}”. It is ready to read and change.`, (t) => `J’ai rédigé « ${t} ». Le document est prêt à lire et à modifier.`),
  wroteEmail: s((t) => `I drafted the email “${t}”. Nothing is sent until you say so.`, (t) => `J’ai préparé le courriel « ${t} ». Rien n’est envoyé sans votre accord.`),
  wroteSlides: s((n, t) => `I made ${n} ${n === "1" ? "slide" : "slides"}: “${t}”.`, (n, t) => `J’ai préparé ${n} ${n === "1" ? "diapositive" : "diapositives"} : « ${t} ».`),
  notesStay: s(() => "The speaker notes are not changed.", () => "Les notes de présentation ne sont pas changées."),
  drawingsGone: s((t) => `These slides lose their table or their chart: ${t}.`, (t) => `Ces diapositives perdent leur tableau ou leur graphique : ${t}.`),
  noRoom: s((t) => `This had no room in the number of slides you asked for: ${t}. With more slides, it can be there.`, (t) => `Ceci n’avait pas de place dans le nombre de diapositives demandé : ${t}. Avec plus de diapositives, ce sera possible.`),
  noMore: s((n, t) => `A new deck has at most ${n} slides. This is not in it: ${t}. Ask for it in a second deck.`, (n, t) => `Une nouvelle présentation a au plus ${n} diapositives. Ceci n’y est pas : ${t}. Demandez-le dans une deuxième présentation.`),
  chartPart: s((t) => `Some lines of a table are not in its chart: ${t}.`, (t) => `Des lignes d’un tableau ne sont pas dans son graphique : ${t}.`),
  notOnChart: s((t) => `Not on the chart, because there is no number I can read: ${t}.`, (t) => `Absent du graphique, faute d’un nombre que je peux lire : ${t}.`),
  unsureChart: s((t) => `These values of a chart are not in your files: ${t}. Please check them.`, (t) => `Ces valeurs d’un graphique ne sont pas dans vos fichiers : ${t}. Vérifiez-les.`),
  wroteSheet: s((t) => `I made the sheet “${t}”.`, (t) => `J’ai préparé la feuille « ${t} ».`),
  totalsAreFormulas: s(() => "The totals are formulas.", () => "Les totaux sont des formules."),
  givenTwice: s(() => "Given more than once, and counted once:", () => "Données plus d’une fois, et comptées une fois :"),
  perhapsTwice: s(() => "These may be the same invoice, and the total counts both:", () => "Ces fichiers sont peut-être la même facture, et le total compte les deux :"),
  noInvoice: s(() => "These gave no amount. Each keeps its line in the sheet:", () => "Ceux-ci n’ont donné aucun montant. Chacun garde sa ligne dans la feuille :"),
  linesToCheck: s((n) => (n === "1" ? "One line has something to check: the last column says what." : `${n} lines have something to check: the last column says what.`), (n) => (n === "1" ? "Une ligne contient quelque chose à vérifier : la dernière colonne dit quoi." : `${n} lignes contiennent quelque chose à vérifier : la dernière colonne dit quoi.`)),
  leftEmpty: s((n) => (n === "1" ? "I left one amount empty: it was not in your request or your files." : `I left ${n} amounts empty: they were not in your request or your files.`), (n) => (n === "1" ? "J’ai laissé un montant vide : il n’était ni dans votre demande ni dans vos fichiers." : `J’ai laissé ${n} montants vides : ils n’étaient ni dans votre demande ni dans vos fichiers.`)),
  proposedOne: s(() => "I propose one change. Accept or reject it.", () => "Je propose une modification. Acceptez-la ou refusez-la."),
  proposed: s((n) => `I propose ${n} changes. Accept or reject them.`, (n) => `Je propose ${n} modifications. Acceptez-les ou refusez-les.`),
  proposedWith: s((n) => (n === "1" ? "I propose one change, with what was waiting. Accept or reject it." : `I propose ${n} changes, with those that were waiting. Accept or reject them.`), (n) => (n === "1" ? "Je propose une modification, avec ce qui attendait. Acceptez-la ou refusez-la." : `Je propose ${n} modifications, avec celles qui attendaient. Acceptez-les ou refusez-les.`)),
  notFound: s((t) => `I did not find an answer for these, so I left them empty: ${t}.`, (t) => `Je n’ai pas trouvé de réponse pour ceci, je l’ai donc laissé vide : ${t}.`),
  noAnswer: s((t) => `I did not find an answer for: ${t}.`, (t) => `Je n’ai pas trouvé de réponse pour : ${t}.`),
  several: s((t) => `Your files give more than one answer, so I chose none: ${t}.`, (t) => `Vos fichiers donnent plus d’une réponse, je n’en ai donc choisi aucune : ${t}.`),
  unfit: s((t) => `These answers do not fit in their field, so I left it empty: ${t}.`, (t) => `Ces réponses n’entrent pas dans leur champ, que j’ai donc laissé vide : ${t}.`),
  personal: s((t) => `Left to you: ${t}.`, (t) => `À remplir par vous : ${t}.`),
  formAsks: s((t) => `This form asks for: ${t}. Attach a file that holds the answers, or write them to me, like “Phone: 514 555-0100”.`, (t) => `Ce formulaire demande : ${t}. Joignez un fichier qui contient les réponses, ou écrivez-les-moi, comme « Téléphone : 514 555-0100 ».`),
  noLabels: s(() => "This form does not say what its blanks are for, so I filled in none.", () => "Ce formulaire ne dit pas à quoi servent ses espaces à remplir : je n’en ai rempli aucun."),
  noPlace: s((t) => `I found no place in this form for: ${t}.`, (t) => `Je n’ai pas trouvé de place dans ce formulaire pour : ${t}.`),
  onlyPrinted: s(() => "This form is only printed: it has no fields to type in, so I could not fill it in here. This is what to write on it. Check each line against the form before you write it.", () => "Ce formulaire est seulement imprimé : il n’a aucun champ où taper, je n’ai donc pas pu le remplir ici. Voici quoi y écrire. Vérifiez chaque ligne sur le formulaire avant de l’écrire."),
  askedAgain: s(() => "(asked more than once on this page: check where it goes)", () => "(demandé plus d’une fois sur cette page : vérifiez où l’écrire)"),
  pagesRead: s((n) => `I looked for the places to fill in on the first ${n} pages only.`, (n) => `J’ai cherché les endroits à remplir dans les ${n} premières pages seulement.`),
  andMore: s((n) => `${n} more`, (n) => `${n} de plus`),
  youSaid: s(() => "From your request.", () => "D’après votre demande."),
  notInMemory: s(() => "I found nothing about this in the memory.", () => "Je n’ai rien trouvé à ce sujet dans la mémoire."),
  inWriting: s(() => "This is in the settings, under “Writing”, and I leave it as it is. Change it or delete it there.", () => "Ceci est dans les réglages, sous « Rédaction », et je le laisse comme il est. Changez-le ou supprimez-le à cet endroit."),
  severalInMemory: s((t) => `Several lines of the memory speak of this, so I deleted none: ${t}. Say which one, or delete it in the settings, under “Memory”.`, (t) => `Plusieurs lignes de la mémoire en parlent, je n’en ai donc supprimé aucune : ${t}. Dites laquelle, ou supprimez-la dans les réglages, sous « Mémoire ».`),
  neverKept: s(
    () => "I never keep a password, the number of a card or of a bank account, nor a social insurance number. Your message itself stays in this conversation until you delete it.",
    () => "Je ne retiens jamais un mot de passe, un numéro de carte ou de compte bancaire, ni un numéro d’assurance sociale. Votre message, lui, reste dans cette conversation jusqu’à ce que vous la supprimiez.",
  ),
  memoryShut: {
    phone: s(() => "The memory is on your computer: nothing is kept in it or deleted from a phone.", () => "La mémoire est sur votre ordinateur : rien n’y est retenu ni supprimé depuis un téléphone."),
    without: s(() => "This conversation is without memory: nothing is kept or deleted from here.", () => "Cette conversation est sans mémoire : rien n’est retenu ni supprimé d’ici."),
    off: s(() => "The memory is off: nothing is kept or deleted. You can turn it on in the settings, under “Memory”.", () => "La mémoire est désactivée : rien n’est retenu ni supprimé. Vous pouvez l’activer dans les réglages, sous « Mémoire »."),
  },
  /** Before what is read in a conversation of before. */
  askedThen: s((day) => `[${day}, the person wrote]`, (day) => `[${day}, la personne a écrit]`),
  answeredThen: s((day) => `[${day}, the assistant answered]`, (day) => `[${day}, l’assistant a répondu]`),
  writtenThen: s((title, day) => `[“${title}”, written on ${day}]`, (title, day) => `[« ${title} », écrit le ${day}]`),
  notSaid: s(() => "I found nothing about this in your past conversations.", () => "Je n’ai rien trouvé à ce sujet dans vos conversations passées."),
  beforeShut: {
    phone: s(() => "Past conversations are searched on your computer, not from a phone.", () => "La recherche dans les conversations passées se fait sur votre ordinateur, pas depuis un téléphone."),
    without: s(() => "This conversation is without memory: I do not look in the others.", () => "Cette conversation est sans mémoire : je ne cherche pas dans les autres."),
    off: s(() => "The memory is off: I do not look in your past conversations. You can turn it on in the settings, under “Memory”.", () => "La mémoire est désactivée : je ne cherche pas dans vos conversations passées. Vous pouvez l’activer dans les réglages, sous « Mémoire »."),
  },
  notKept: {
    typed: s(() => "I keep only what you type yourself, like “Remember that the office closes at 4 p.m.” I kept nothing.", () => "Je ne retiens que ce que vous tapez vous-même, comme « Retiens que le bureau ferme à 16 h ». Je n’ai rien retenu."),
    one: s(() => "I keep one thing at a time, in a sentence or two. I kept nothing.", () => "Je retiens une chose à la fois, en une phrase ou deux. Je n’ai rien retenu."),
    all: s(() => "Everything can be deleted at once in the settings, under “Memory”. I deleted nothing.", () => "Tout peut être supprimé d’un coup dans les réglages, sous « Mémoire ». Je n’ai rien supprimé."),
  },
  quoted: s((t) => `“${t}”`, (t) => `« ${t} »`),
  offerToKeep: s((t) => `Remember this? ${t}.`, (t) => `Retenir ceci? ${t}.`),
  asBefore: s(() => "The text stays as it was: I took back the changes that were waiting.", () => "Le texte reste comme il était : j’ai retiré les modifications qui attendaient."),
  notAccepted: s(() => "Some changes still wait for your yes: they are not in what leaves. To send them too, accept them first, then ask again.", () => "Des modifications attendent encore votre accord : elles ne sont pas dans cet envoi. Pour les envoyer aussi, acceptez-les d’abord, puis redemandez."),
  noChange: s(() => "I have no change to propose. Tell me which words to change, or ask for a new document.", () => "Je n’ai aucune modification à proposer. Dites-moi quels mots changer, ou demandez un nouveau document."),
  keptAsItWas: s((list) => `Part of the text stays as it was. The new wording lost or changed this: ${list}.`, (list) => `Une partie du texte reste comme elle était. La nouvelle version perdait ou changeait ceci : ${list}.`),
  gone: s((list) => `No longer in the text: ${list}.`, (list) => `Ne figure plus dans le texte : ${list}.`),
  toCheck: s((list) => `Check this before you accept: ${list}.`, (list) => `À vérifier avant d’accepter : ${list}.`),
  onlySubject: s(() => "Only the subject changes. The rest of your request is not done: ask for it again, on its own.", () => "Seul l’objet change. Le reste de votre demande n’est pas fait : redemandez-le, tout seul."),
  undo: s((n) => (n === "1" ? "Done: the last change is undone." : `Done: the last ${n} changes are undone.`), (n) => (n === "1" ? "C’est fait : la dernière modification est annulée." : `C’est fait : les ${n} dernières modifications sont annulées.`)),
  redo: s((n) => (n === "1" ? "Done: the change is back." : `Done: ${n} changes are back.`), (n) => (n === "1" ? "C’est fait : la modification est rétablie." : `C’est fait : ${n} modifications sont rétablies.`)),
  waitsAgain: s(() => "What was waiting before it waits for your yes again.", () => "Ce qui attendait avant attend de nouveau votre accord."),
  withdrawn: s(() => "Done: I took back what I proposed.", () => "C’est fait : j’ai retiré ce que je proposais."),
  farthest: s(() => "That is as far back as I can go. Older versions are in History.", () => "Je ne peux pas revenir plus loin. Les versions plus anciennes sont dans l’historique."),
  pickVersion: s(() => "I can only take back the last changes, in their order. For another one, open History and pick the version you want.", () => "Je peux seulement annuler les dernières modifications, dans leur ordre. Pour une autre, ouvrez l’historique et choisissez la version voulue."),
  nothingDone: s(() => "My last answer changed nothing in this document, so I took nothing back. To undo an earlier change, use the undo arrow.", () => "Ma dernière réponse n’a rien changé dans ce document : je n’ai donc rien annulé. Pour annuler une modification plus ancienne, utilisez la flèche d’annulation."),
  nothingBack: s(() => "There is no change to go back to in this document.", () => "Il n’y a aucune modification sur laquelle revenir dans ce document."),
  badFormula: s((n) => (n === "1" ? "I left out one thing I could not check." : `I left out ${n} things I could not check.`), (n) => (n === "1" ? "J’ai écarté un élément que je n’ai pas pu vérifier." : `J’ai écarté ${n} éléments que je n’ai pas pu vérifier.`)),
  notRead: s((list) => `Not counted, because there is no number I can read: ${list}.`, (list) => `Non compté, faute d’un nombre que je peux lire : ${list}.`),
  putLast: s((list) => `Put last, because there is no number I can read: ${list}.`, (list) => `Mis à la fin, faute d’un nombre que je peux lire : ${list}.`),
  sorted: s((area) => `I sorted the cells ${area} and nothing else.`, (area) => `J’ai trié les cellules ${area} et rien d’autre.`),
  notSorted: s((cell) => `I did not sort: the formula in ${cell} depends on the order of the rows, and its figures would be wrong.`, (cell) => `Je n’ai pas trié : la formule de ${cell} dépend de l’ordre des lignes, et ses chiffres seraient faux.`),
  readsMoved: s((cells) => `To check (${cells}): only some of the rows that I sorted are read there, and they hold other figures now.`, (cells) => `À vérifier (${cells}) : seulement certaines des lignes triées y sont lues, et elles contiennent maintenant d’autres chiffres.`),
  copied: s((t) => `The tab “${t}” is a copy of the values: it does not follow the first sheet.`, (t) => `L’onglet « ${t} » est une copie des valeurs : il ne suit pas la première feuille.`),
  coloured: s((fill, rows) => `${{ red: "Red", yellow: "Yellow", green: "Green" }[fill]}: ${rows}.`, (fill, rows) => `${{ red: "Rouge", yellow: "Jaune", green: "Vert" }[fill]} : ${rows}.`),
  threeColours: s(() => "A cell can be red, yellow or green.", () => "Une cellule peut être rouge, jaune ou verte."),
  rows: s((n, list) => (n === "1" ? `row ${list}` : Number(n) > 12 ? `${n} rows` : `rows ${list}`), (n, list) => (n === "1" ? `ligne ${list}` : Number(n) > 12 ? `${n} lignes` : `lignes ${list}`)),
  noRow: s(() => "no row", () => "aucune ligne"),
  /** For the model, not the person. */
  wrongLines: s((t) => `These lines do not work. Write only these lines again, corrected, in the same form; leave out one that cannot be corrected:\n${t}`, (t) => `Ces lignes ne fonctionnent pas. Récrivez seulement ces lignes, corrigées, sous la même forme ; laissez de côté celle qui ne peut pas l’être :\n${t}`),
  missingCells: s((t) => `In this sheet, these cells were left empty: nobody gave the number, or the formula gives an error.\n${t}\nWrite one CELL line for each one that can be worked out from the data, as a formula, like CELL B3: =42-4. Write nothing for the others.`, (t) => `Dans cette feuille, ces cellules sont restées vides : personne n’a donné le nombre, ou la formule donne une erreur.\n${t}\nÉcrivez une ligne CELL pour chacune qui se calcule à partir des données, comme formule, par exemple CELL B3: =42-4. N’écrivez rien pour les autres.`),
  noNumbers: s(() => "I found no column of numbers to add up.", () => "Je n’ai trouvé aucune colonne de nombres à additionner."),
  leftOut: s((t) => `${t} is long: I read only the parts closest to your request.`, (t) => `${t} est long : je n’ai lu que les parties les plus proches de votre demande.`),
  leftOutEdit: s((t) => `${t} is long: I did not reach the end of it.`, (t) => `${t} est long : je ne suis pas allé jusqu’à la fin.`),
  notAllowed: s((t) => `I could not read ${t}: Cocoon does not have access to it. Give access, then ask again.`, (t) => `Je n’ai pas pu lire ${t} : Cocoon n’y a pas accès. Donnez l’accès, puis redemandez.`),
  unread: s((t) => `I could not read ${t}.`, (t) => `Je n’ai pas pu lire ${t}.`),
  blank: s((t) => `${t} is empty: there is nothing to read in it yet.`, (t) => `${t} est vide : il n’y a encore rien à y lire.`),
  connectorOff: s((t) => `I could not read ${t}: the connection is off. Turn it on in Connections.`, (t) => `Je n’ai pas pu lire ${t} : la connexion est désactivée. Activez-la dans Connexions.`),
  nothingFound: s(() => "I found nothing about this in the folders you allowed.", () => "Je n’ai rien trouvé à ce sujet dans les dossiers autorisés."),
  noFolder: s(() => "Cocoon has no folder to search yet. Allow a folder, or attach a file.", () => "Cocoon n’a encore aucun dossier où chercher. Autorisez un dossier ou joignez un fichier."),
  empty: s(() => "I have no answer to give. Say it another way, or attach the document it is about.", () => "Je n’ai pas de réponse à donner. Reformulez, ou joignez le document concerné."),
  tooLong: s(() => "This is too long to write in one go. Ask for one part at a time.", () => "C’est trop long à écrire d’un coup. Demandez une partie à la fois."),
  cut: s(() => "This stops before its end: it was too long to write in one go. Ask for the rest, or for one part at a time.", () => "Ceci s’arrête avant la fin : c’était trop long à écrire d’un coup. Demandez la suite, ou une partie à la fois."),
  weak: s((l) => `I write ${l} poorly, and I cannot check it. Have someone who knows ${l} read it before you use it.`, (l) => `J’écris mal en ${l}, et je ne peux pas le vérifier. Faites lire ce texte par quelqu’un qui connaît cette langue avant de l’utiliser.`),
  olderSaid: s((t) => `“${t}” is the older version, as you said.`, (t) => `« ${t} » est la version la plus ancienne, comme vous l’avez dit.`),
  olderName: s((t) => `I took “${t}” as the older version, from the names of the files. If it is the other way round, tell me.`, (t) => `J’ai pris « ${t} » comme version la plus ancienne, d’après le nom des fichiers. Si c’est l’inverse, dites-le-moi.`),
  olderOpen: s((t) => `I took the open document, “${t}”, as the older version. If it is the other way round, tell me.`, (t) => `J’ai pris le document ouvert, « ${t} », comme version la plus ancienne. Si c’est l’inverse, dites-le-moi.`),
  olderAdded: s((t) => `I took “${t}” as the older version, because you added it first. If it is the other way round, tell me.`, (t) => `J’ai pris « ${t} » comme version la plus ancienne, car vous l’avez ajouté en premier. Si c’est l’inverse, dites-le-moi.`),
  sameWords: s(() => "The two versions say the same thing, word for word.", () => "Les deux versions disent la même chose, mot pour mot."),
  sameButNotes: s(() => "I found no word that changed. Read the notes: they say what else differs, or what I could not compare.", () => "Je n’ai trouvé aucun mot qui a changé. Lisez les notes : elles disent ce qui diffère d’autre, ou ce que je n’ai pas pu comparer."),
  noWords: s((t) => `I found no words in ${t}, so I cannot compare the two.`, (t) => `Je n’ai trouvé aucun mot dans ${t} : je ne peux donc pas comparer les deux.`),
  noText: s(() => "There is nothing between your quotation marks. Paste the text there, or attach a file.", () => "Il n’y a rien entre vos guillemets. Collez-y le texte, ou joignez un fichier."),
  welcome: s(() => "You’re welcome.", () => "Avec plaisir."),
  stopped: s(() => "Stopped", () => "Arrêté"),
  noEmail: s(() => "There is no email to send here. Ask me to write one first.", () => "Il n’y a pas de courriel à envoyer ici. Demandez-moi d’abord d’en rédiger un."),
  noDocUpload: s(() => "There is no document to upload here. Open or write one first.", () => "Il n’y a pas de document à téléverser ici. Ouvrez-en un ou rédigez-le d’abord."),
  noRecipient: s(() => "This email has no valid address yet. Fill in “To”, then ask me again.", () => "Ce courriel n’a pas encore d’adresse valide. Remplissez « À », puis redemandez-moi."),
  badAddress: s((t) => `I cannot send to “${t}”: this is not an address that the mail services take. Correct it, then ask me again.`, (t) => `Je ne peux pas envoyer à « ${t} » : ce n’est pas une adresse que les services de courriel acceptent. Corrigez-la, puis redemandez-moi.`),
  hiddenCopy: s((a) => `A hidden copy is added when the email leaves. Ask me then: “Send this email, bcc ${a}”.`, (a) => `Une copie cachée s’ajoute au moment de l’envoi. Demandez alors : « Envoie ce courriel, cci ${a} ».`),
  sendOff: s(
    () => "Sending is off. Turn on Google Workspace or Microsoft 365 in Connections and allow it to send. Or save the email as an .eml file and open it in your mail app.",
    () => "L’envoi est désactivé. Activez Google Workspace ou Microsoft 365 dans Connexions et autorisez l’envoi. Vous pouvez aussi enregistrer le courriel en fichier .eml et l’ouvrir dans votre logiciel de messagerie.",
  ),
  uploadOff: s(
    () => "Uploading is off. Turn on Google Workspace or Microsoft 365 in Connections and allow it to add files. You can still save the document on this computer.",
    () => "Le téléversement est désactivé. Activez Google Workspace ou Microsoft 365 dans Connexions et autorisez l’ajout de fichiers. Vous pouvez toujours enregistrer le document sur cet ordinateur.",
  ),
  picturesStay: s(() => "The pictures of this email will not leave with it: this connection sends the words only. To send them, save the email as an .eml file.", () => "Les images de ce courriel ne partiront pas : cette connexion n’envoie que les mots. Pour les envoyer, enregistrez le courriel en fichier .eml."),
  askSend: s((a, t) => `The email to ${a} is ready to leave with ${t}. Check it, then approve.`, (a, t) => `Le courriel à ${a} est prêt à partir avec ${t}. Vérifiez-le, puis donnez votre accord.`),
  askUpload: s((f, t) => `${f} is ready to go to ${t}. Check it, then approve.`, (f, t) => `${f} est prêt à être téléversé vers ${t}. Vérifiez, puis donnez votre accord.`),
  sent: s((a) => `Sent to ${a}.`, (a) => `Envoyé à ${a}.`),
  uploaded: s((f, t) => `${f} is now in ${t}.`, (f, t) => `${f} est maintenant dans ${t}.`),
  denied: s(() => "Nothing left this computer.", () => "Rien n’a quitté cet ordinateur."),
  expired: s(() => "The approval expired. Nothing left this computer.", () => "La demande d’accord a expiré. Rien n’a quitté cet ordinateur."),
  sendFailed: s((t) => `It was not sent. ${t}`, (t) => `L’envoi a échoué. ${t}`),
  uploadFailed: s((t) => `It was not uploaded. ${t}`, (t) => `Le téléversement a échoué. ${t}`),
};

/** What the list of the differences does not hold. */
export const APART = {
  pictures: b("The pictures are not compared.", "Les images ne sont pas comparées."),
  margins: b("Headers, footers and page numbers are not compared.", "Les en-têtes, les pieds de page et les numéros de page ne sont pas comparés."),
  loose: b("In a PDF, an empty cell of a table cannot be seen: check that each number stands in the right column.", "Dans un PDF, une case vide d’un tableau ne se voit pas : vérifiez que chaque nombre est dans la bonne colonne."),
  silent: (name: string, pages: string, many: boolean) => b(`${name}: no words could be read on ${many ? "pages" : "page"} ${pages}.`, `${name} : aucun mot n’a pu être lu ${many ? "aux pages" : "à la page"} ${pages}.`),
  renumbered: (n: number) => b(n === 1 ? "One paragraph has another number; its words are the same." : `${n} paragraphs have another number; their words are the same.`, n === 1 ? "Un paragraphe a changé de numéro; ses mots sont les mêmes." : `${n} paragraphes ont changé de numéro; leurs mots sont les mêmes.`),
  retouched: (n: number) => b(n === 1 ? "In one sentence, only capitals or punctuation changed." : `In ${n} sentences, only capitals or punctuation changed.`, n === 1 ? "Dans une phrase, seules les majuscules ou la ponctuation ont changé." : `Dans ${n} phrases, seules les majuscules ou la ponctuation ont changé.`),
  more: (n: number) => b(n === 1 ? "One more difference is not listed." : `${n} more differences are not listed.`, n === 1 ? "Une autre différence n’est pas dans la liste." : `${n} autres différences ne sont pas dans la liste.`),
  told: (names: string, words: Bilingual) => b(`${names}: ${words.en}`, `${names} : ${words.fr}`),
};

/** Why a line of the model does not work, said to the model. */
export const LINE = {
  notGiven: s((n) => `nobody gave ${n}: write the calculation from the cells`, (n) => `personne n’a donné ${n} : écrivez le calcul à partir des cellules`),
  twice: s((n) => `${n} is counted twice in this sum`, (n) => `${n} est compté deux fois dans cette somme`),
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

/** The notes of a meeting. */
export const NOTED = {
  decided: b("Decided", "Décisions"),
  todo: b("To do", "À faire"),
  nobody: b("Nobody was named.", "Personne n’a été nommé."),
  nothing: b("Nothing was decided.", "Rien n’a été décidé."),
  noTask: b("Nothing to do.", "Rien à faire."),
};
