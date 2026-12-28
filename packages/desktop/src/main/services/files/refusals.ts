import { diskFull, GatewayError, isDiskFull } from "@cocoon/gateway";
import { w } from "./words.js";

/** The same words, unless a full disk is the reason. */
const orFull = (cause: unknown, otherwise: GatewayError): GatewayError => (isDiskFull(cause) ? diskFull() : otherwise);

/** What a person reads when a file cannot be opened, made or saved. */
export const fail = {
  unknownType: (name: string) =>
    new GatewayError("unsupported", w(
      `Cocoon cannot open “${name}”. It opens Word, Excel, PowerPoint, CSV, PDF, email, text and picture files.`,
      `Cocoon ne peut pas ouvrir « ${name} ». Il ouvre les fichiers Word, Excel, PowerPoint, CSV, PDF, courriel, texte et image.`,
    )),
  damaged: (name: string, cause?: unknown) =>
    orFull(cause, new GatewayError("unsupported", w(
      `“${name}” could not be read. It may be damaged.`,
      `« ${name} » n’a pas pu être lu. Il est peut-être endommagé.`,
    ))),
  locked: (name: string) =>
    new GatewayError("unsupported", w(
      `“${name}” is locked with a password. Save a copy without the password, then open the copy.`,
      `« ${name} » est protégé par un mot de passe. Enregistrez-en une copie sans mot de passe, puis ouvrez la copie.`,
    )),
  empty: (name: string) =>
    new GatewayError("unsupported", w(
      `“${name}” is empty. If it is still being downloaded, wait a moment, then try again.`,
      `« ${name} » est vide. S’il est encore en téléchargement, attendez un moment, puis réessayez.`,
    )),
  /** The disk did not give the file. */
  unread: (name: string, cause: unknown): GatewayError => {
    const code = (cause as NodeJS.ErrnoException).code ?? "";
    if (code === "ENOENT" || code === "ENOTDIR") return fail.missing(name);
    if (["EACCES", "EPERM", "EBUSY"].includes(code)) {
      return new GatewayError("not_allowed", w(
        `This computer does not let Cocoon open “${name}”. Another program may be using it, or you may not have the right to read it.`,
        `Cet ordinateur ne laisse pas Cocoon ouvrir « ${name} ». Un autre logiciel l’utilise peut-être, ou vous n’avez pas le droit de le lire.`,
      ));
    }
    return new GatewayError("not_found", w(
      `“${name}” cannot be reached. Check the disk or the network where it is, then try again.`,
      `« ${name} » est hors d’atteinte. Vérifiez le disque ou le réseau où il se trouve, puis réessayez.`,
    ));
  },
  missing: (name: string) =>
    new GatewayError("not_found", w(`“${name}” is no longer there.`, `« ${name} » n’est plus là.`)),
  tooLarge: (name: string) =>
    new GatewayError("too_large", w(`“${name}” is too large to open here.`, `« ${name} » est trop volumineux pour être ouvert ici.`)),
  cannotBecome: (format: string) =>
    new GatewayError("unsupported", w(
      `This work cannot be saved as ${format.toUpperCase()}.`,
      `Ce travail ne peut pas être enregistré en ${format.toUpperCase()}.`,
    )),
  noPdf: () =>
    new GatewayError("unsupported", w(
      "Cocoon cannot make a PDF by itself here. Print this page from your browser and choose “Save as PDF”.",
      "Cocoon ne peut pas créer un PDF ici. Imprimez cette page à partir de votre navigateur et choisissez « Enregistrer au format PDF ».",
    )),
  changed: (name: string) =>
    new GatewayError("stale", w(
      `“${name}” was changed by another program. Save a copy, or open it again.`,
      `« ${name} » a été modifié par un autre logiciel. Enregistrez une copie ou ouvrez-le de nouveau.`,
    )),
  nothingToReplace: () =>
    new GatewayError("bad_request", w("There is no file to replace yet. Save a copy.", "Il n’y a pas encore de fichier à remplacer. Enregistrez une copie.")),
  wrongEnding: (format: string) =>
    new GatewayError("bad_request", w(`The file name must end in .${format}.`, `Le nom du fichier doit se terminer par .${format}.`)),
  badFormula: ([sheet = "", cell = ""]: string[] = []) =>
    new GatewayError("not_allowed", w(
      `The formula in cell ${cell} of “${sheet}” looks outside this file, or at a sheet that is not there. Correct it, then save.`,
      `La formule de la cellule ${cell} de « ${sheet} » cherche hors du fichier, ou dans une feuille qui n’existe pas. Corrigez-la, puis enregistrez.`,
    )),
  notWritten: (cause?: unknown) =>
    orFull(cause, new GatewayError("internal", w("The file could not be written. Your work is still here.", "Le fichier n’a pas pu être écrit. Votre travail est toujours ici."))),
  notFilled: (label = "") =>
    new GatewayError("unsupported", w(
      `This form did not take the answer${label ? ` in “${label}”` : ""}. Emojis are often the reason: take them out, then save again. No file was written.`,
      `Ce formulaire n’a pas accepté la réponse${label ? ` dans « ${label} »` : ""}. Les émojis en sont souvent la cause : retirez-les, puis enregistrez de nouveau. Aucun fichier n’a été écrit.`,
    )),
  noBackup: () =>
    new GatewayError("not_found", w("There is no earlier version of this file.", "Il n’y a pas de version antérieure de ce fichier.")),
  /** `names`: those that cannot be read. `left`: there are others, that the time given to the search did not reach. */
  notFoundNorRead: (names: string[], left: boolean) => {
    const list = names.slice(0, 5).join(", ");
    const more = names.length - 5;
    const said = (found: string, refused: string, goOn: string): string => found + (names.length ? refused : "") + (left ? goOn : "");
    return new GatewayError("unsupported", w(
      said(
        "I found nothing about this in the files I could read.",
        ` I could not read ${list}${more > 0 ? ` and ${more} more` : ""}: the answer may be there.`,
        " I have not read them all yet, ask again and I go on.",
      ),
      said(
        "Je n’ai rien trouvé à ce sujet dans les fichiers que j’ai pu lire.",
        ` Je n’ai pas pu lire ${list}${more > 0 ? ` et ${more} de plus` : ""} : la réponse s’y trouve peut-être.`,
        " Je ne les ai pas encore tous lus, redemandez et je continue.",
      ),
    ));
  },
  searchFailed: (cause: unknown) =>
    orFull(cause, new GatewayError("internal", w("The search did not work. Try again.", "La recherche n’a pas fonctionné. Réessayez."))),
};
