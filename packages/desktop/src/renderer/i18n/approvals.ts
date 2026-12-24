import type { Approval, LocaleCode } from "@cocoon/shared";
import { words } from "./index.js";

/** What leaves the computer, and the yes or no. */
export const approvalWords = words({
  en: {
    leaves: "What leaves",
    to: "To",
    through: "Through",
    preview: "Content sent",
    deny: "Refuse",
    decideOnComputer: "Decide on your computer",
    decideLine: "Only the computer can allow this.",
    offline: "Cocoon is not connected. You can decide when it is back.",
    timeLeft: "{time} left",
    announced: "To decide: {title}",
    denied: "Refused",
    deniedLine: "Nothing left this computer.",
    expired: "Time ran out",
    expiredLine: "Nothing left this computer. Ask again.",
    failed: "Not done",
    failedLine: "Check your account, then try again.",
  },
  fr: {
    leaves: "Ce qui part",
    to: "À",
    through: "Par",
    preview: "Contenu envoyé",
    deny: "Refuser",
    decideOnComputer: "Décidez sur votre ordinateur",
    decideLine: "Seul l’ordinateur peut l’autoriser.",
    offline: "Cocoon n’est pas joignable. Vous pourrez décider à son retour.",
    timeLeft: "Il reste {time}",
    announced: "À décider : {title}",
    denied: "Refusé",
    deniedLine: "Rien n’a quitté cet ordinateur.",
    expired: "Délai écoulé",
    expiredLine: "Rien n’a quitté cet ordinateur. Redemandez.",
    failed: "Échec",
    failedLine: "Vérifiez votre compte, puis réessayez.",
  },
});

interface ActWords {
  ask: string;
  act: string;
  /** What happens after a yes. */
  after: string;
  doing: string;
  done: string;
}

/** Each act has its own question and its own button: never « OK ». */
export const actWords: Record<Approval["actionType"], Record<LocaleCode, ActWords>> = {
  send_email: {
    en: { ask: "Send this email?", act: "Send", after: "A sent email cannot be taken back.", doing: "Sending", done: "Email sent" },
    fr: { ask: "Envoyer ce courriel?", act: "Envoyer", after: "Un courriel envoyé ne peut pas être repris.", doing: "Envoi", done: "Courriel envoyé" },
  },
  upload_file: {
    en: { ask: "Upload this file?", act: "Upload", after: "A copy goes to your account.", doing: "Uploading", done: "File uploaded" },
    fr: { ask: "Téléverser ce fichier?", act: "Téléverser", after: "Une copie va dans votre compte.", doing: "Téléversement", done: "Fichier téléversé" },
  },
  share_file: {
    en: { ask: "Share this file?", act: "Share", after: "These people can open it right away.", doing: "Sharing", done: "File shared" },
    fr: { ask: "Partager ce fichier?", act: "Partager", after: "Ces personnes pourront l’ouvrir tout de suite.", doing: "Partage", done: "Fichier partagé" },
  },
  delete_file: {
    en: { ask: "Delete this file?", act: "Delete", after: "It is removed from the place above.", doing: "Deleting", done: "File deleted" },
    fr: { ask: "Supprimer ce fichier?", act: "Supprimer", after: "Il est retiré de l’endroit ci-dessus.", doing: "Suppression", done: "Fichier supprimé" },
  },
  browser_submit: {
    en: { ask: "Submit this form?", act: "Submit", after: "The page receives these values.", doing: "Submitting", done: "Form submitted" },
    fr: { ask: "Soumettre ce formulaire?", act: "Soumettre", after: "La page reçoit ces valeurs.", doing: "Envoi", done: "Formulaire soumis" },
  },
};
