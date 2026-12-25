import type { Approval, LocaleCode } from "@cocoon/shared";
import { words } from "./index.js";

/** What leaves the computer, and the yes or no. */
export const approvalWords = words({
  en: {
    leaves: "What leaves",
    to: "To",
    through: "Through",
    from: "From",
    preview: "Content sent",
    decideOnComputer: "Decide on your computer",
    decideLine: "Only the computer can allow this.",
    offline: "Cocoon is not connected. You can decide when it is back.",
    timeLeft: "{time} left",
    announced: "To decide: {title}",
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
    from: "De",
    preview: "Contenu envoyé",
    decideOnComputer: "Décidez sur votre ordinateur",
    decideLine: "Seul l’ordinateur peut l’autoriser.",
    offline: "Cocoon n’est pas joignable. Vous pourrez décider à son retour.",
    timeLeft: "Il reste {time}",
    announced: "À décider : {title}",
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
  no: string;
  /** What happens after a yes. */
  after: string;
  doing: string;
  done: string;
  refused: string;
}

/** Each act has its own question and its own two words: never « OK », nor « Refuse », which leaves one to wonder what. */
export const actWords: Record<Approval["actionType"], Record<LocaleCode, ActWords>> = {
  send_email: {
    en: { ask: "Send this email?", act: "Send", no: "Don’t send", after: "A sent email cannot be taken back.", doing: "Sending", done: "Email sent", refused: "Email not sent" },
    fr: { ask: "Envoyer ce courriel?", act: "Envoyer", no: "Ne pas envoyer", after: "Un courriel envoyé ne peut pas être repris.", doing: "Envoi", done: "Courriel envoyé", refused: "Courriel non envoyé" },
  },
  upload_file: {
    en: { ask: "Upload this file?", act: "Upload", no: "Don’t upload", after: "A copy goes to your account.", doing: "Uploading", done: "File uploaded", refused: "File not uploaded" },
    fr: { ask: "Téléverser ce fichier?", act: "Téléverser", no: "Ne pas téléverser", after: "Une copie va dans votre compte.", doing: "Téléversement", done: "Fichier téléversé", refused: "Fichier non téléversé" },
  },
  share_file: {
    en: { ask: "Share this file?", act: "Share", no: "Don’t share", after: "These people can open it right away.", doing: "Sharing", done: "File shared", refused: "File not shared" },
    fr: { ask: "Partager ce fichier?", act: "Partager", no: "Ne pas partager", after: "Ces personnes pourront l’ouvrir tout de suite.", doing: "Partage", done: "Fichier partagé", refused: "Fichier non partagé" },
  },
  delete_file: {
    en: { ask: "Delete this file?", act: "Delete", no: "Don’t delete", after: "It is removed from the place above.", doing: "Deleting", done: "File deleted", refused: "File kept" },
    fr: { ask: "Supprimer ce fichier?", act: "Supprimer", no: "Ne pas supprimer", after: "Il est retiré de l’endroit ci-dessus.", doing: "Suppression", done: "Fichier supprimé", refused: "Fichier gardé" },
  },
  browser_submit: {
    en: { ask: "Submit this form?", act: "Submit", no: "Don’t submit", after: "The page receives these values.", doing: "Submitting", done: "Form submitted", refused: "Form not submitted" },
    fr: { ask: "Soumettre ce formulaire?", act: "Soumettre", no: "Ne pas soumettre", after: "La page reçoit ces valeurs.", doing: "Envoi", done: "Formulaire soumis", refused: "Formulaire non soumis" },
  },
};
