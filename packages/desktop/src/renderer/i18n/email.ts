import { words } from "./index.js";

export const emailWords = words({
  en: {
    email: "Email", to: "To", cc: "Cc", subject: "Subject", body: "Message", noSubject: "No subject",
    remove: "Remove {name}", notAddress: "“{text}” is not an address. Example: name@example.com.", twice: "{name} is already there.",
    added: "{name} added.", addedMany: "{n} addresses added.", removed: "{name} removed.",
    received: "Message received from {from}",
    copy: "Copy", copied: "Copied.", copyFailed: "Could not copy. Select the text, then copy it.",
    send: "Send with {account}", sendWhy: "Add an address.", noWords: "Write a message first.",
    ask: "Send this email with {account}, to {to}.",
    asked: "Nothing leaves before you allow it.",
    connect: "Connect an account to send",
    proposed: "Change", now: "Now", after: "Proposed", none: "Nobody", accept: "Accept", reject: "Reject",
  },
  fr: {
    email: "Courriel", to: "À", cc: "Cc", subject: "Objet", body: "Message", noSubject: "Sans objet",
    remove: "Retirer {name}", notAddress: "« {text} » n’est pas une adresse. Exemple : nom@exemple.com.", twice: "{name} y est déjà.",
    added: "{name} ajouté.", addedMany: "{n} adresses ajoutées.", removed: "{name} retiré.",
    received: "Message reçu de {from}",
    copy: "Copier", copied: "Copié.", copyFailed: "Copie impossible. Sélectionnez le texte, puis copiez-le.",
    send: "Envoyer avec {account}", sendWhy: "Ajoutez une adresse.", noWords: "Écrivez d’abord un message.",
    ask: "Envoyez ce courriel avec {account}, à {to}.",
    asked: "Rien ne part sans votre autorisation.",
    connect: "Connecter un compte pour envoyer",
    proposed: "Modification", now: "Actuel", after: "Proposé", none: "Personne", accept: "Accepter", reject: "Refuser",
  },
});
