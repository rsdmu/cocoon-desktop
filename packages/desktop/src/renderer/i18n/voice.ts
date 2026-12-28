import { words } from "./index.js";

/** Speaking to Cocoon. */
export const voiceWords = words({
  en: {
    speak: "Speak",
    stop: "Stop, and keep the words",
    ending: "Writing the last words",
    listening: "Cocoon is listening",
    written: "Written. Read it before you send.",
    first: "Cocoon can write what is said, on this computer. The sound goes nowhere.",
    size: "Needed once: a download of {size}.",
    get: "Download",
    notNow: "Not now",
    ready: "Ready. Press the microphone and speak.",
    notAllowed: "The microphone is closed to Cocoon. Allow it in the settings of your computer.",
    noMicrophone: "No microphone was found. Plug one in, then try again.",
    lost: "The microphone stopped. The words until then are kept.",
    longest: "Five minutes at most. Press again to go on.",
    failed: "What was said could not be written. Try again.",
  },
  fr: {
    speak: "Parler",
    stop: "Arrêter et garder les mots",
    ending: "Écriture des derniers mots",
    listening: "Cocoon écoute",
    written: "C’est écrit. Relisez avant d’envoyer.",
    first: "Cocoon peut écrire ce qui se dit, sur cet ordinateur. Le son ne va nulle part.",
    size: "Nécessaire une seule fois : un téléchargement de {size}.",
    get: "Télécharger",
    notNow: "Pas maintenant",
    ready: "Prêt. Appuyez sur le micro et parlez.",
    notAllowed: "Le micro est fermé à Cocoon. Autorisez-le dans les réglages de votre ordinateur.",
    noMicrophone: "Aucun micro trouvé. Branchez-en un, puis réessayez.",
    lost: "Le micro s’est arrêté. Les mots dits jusque-là sont gardés.",
    longest: "Cinq minutes au plus. Appuyez encore pour continuer.",
    failed: "Ce qui a été dit n’a pas pu être écrit. Réessayez.",
  },
});
