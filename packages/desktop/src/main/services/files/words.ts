import type { Bilingual } from "@cocoon/shared";

/** What a person reads about a file. Nothing is lost in silence: each loss has its sentence. */
export const w = (en: string, fr: string): Bilingual => ({ en, fr });

export const warn = {
  tracked: w(
    "This file has tracked changes. You see the text as if they were all accepted.",
    "Ce fichier contient des modifications suivies. Vous voyez le texte comme si elles étaient toutes acceptées.",
  ),
  comments: w("The comments stay in the Word file but are not shown here.", "Les commentaires restent dans le fichier Word, mais ne sont pas affichés ici."),
  notes: w("The footnotes stay in the Word file but are not shown here.", "Les notes de bas de page restent dans le fichier Word, mais ne sont pas affichées ici."),
  headers: w("The header and footer stay in the Word file but are not shown here.", "L’en-tête et le pied de page restent dans le fichier Word, mais ne sont pas affichés ici."),
  boxes: w("Text boxes, charts and drawings stay in the Word file but are not shown here.", "Les zones de texte, les graphiques et les dessins restent dans le fichier Word, mais ne sont pas affichés ici."),
  equations: w("The equations stay in the Word file but are not shown here.", "Les équations restent dans le fichier Word, mais ne sont pas affichées ici."),
  objects: w("Objects from other programs stay in the Word file but cannot be opened here.", "Les objets d’autres logiciels restent dans le fichier Word, mais ne peuvent pas être ouverts ici."),
  macros: w("This file contains macros. They are never run.", "Ce fichier contient des macros. Elles ne sont jamais exécutées."),
  oddPictures: w("Some pictures are in a format that cannot be shown here. They stay in the Word file.", "Certaines images sont dans un format qui ne peut pas être affiché ici. Elles restent dans le fichier Word."),
  linkedPictures: w(
    "Some pictures are on the web or in another file, and this file only links to them. Cocoon does not fetch them. The links stay in the Word file.",
    "Certaines images sont sur le Web ou dans un autre fichier, et ce fichier n’en contient que le lien. Cocoon ne va pas les chercher. Les liens restent dans le fichier Word.",
  ),
  mergedCells: w("Some table cells are merged. They are shown as separate cells.", "Certaines cellules de tableau sont fusionnées. Elles sont affichées séparément."),
  longFile: w("This file is very long. Only its beginning is shown.", "Ce fichier est très long. Seul le début est affiché."),
  encoding: w("The letters of this file are in an old encoding. Check the accents.", "Les lettres de ce fichier sont dans un ancien encodage. Vérifiez les accents."),
  htmlMail: w("The layout of the message was removed. Only its words are kept.", "La mise en page du message a été retirée. Seul le texte est conservé."),
  attachments: (names: string) => w(`Attachments not opened: ${names}.`, `Pièces jointes non ouvertes : ${names}.`),
  noText: w("No words were found in this file.", "Aucun texte n’a été trouvé dans ce fichier."),
  pagesMissing: w("Only part of the scanned pages could be read.", "Seule une partie des pages numérisées a pu être lue."),
  ocr: w("The words of the scanned pages were read by this computer. Check names and numbers.", "Le texte des pages numérisées a été lu par cet ordinateur. Vérifiez les noms et les chiffres."),
  csvOneSheet: w("Only the first sheet is in a CSV file.", "Un fichier CSV ne contient que la première feuille."),
  sourceGone: w("The original file could not be used. A new file was made, without the original styles.", "Le fichier d’origine n’a pas pu être utilisé. Un nouveau fichier a été créé, sans les styles d’origine."),
  imageLost: w("A picture could not be added. Its description is there instead.", "Une image n’a pas pu être ajoutée. Sa description la remplace."),
  unsurePlace: w(
    "A link, a note or a picture may be missing or in the wrong place, because the words around it moved. Check the Word file.",
    "Un lien, une note ou une image peut manquer ou être au mauvais endroit, parce que les mots autour ont changé de place. Vérifiez le fichier Word.",
  ),
  webp: w("A WebP picture is in the file. Some programs, among them older versions of Word, do not show this format.", "Une image WebP est dans le fichier. Certains logiciels, dont d’anciennes versions de Word, n’affichent pas ce format."),
  undrawn: (labels: string) =>
    w(`These answers may not show in full on the form, though they are in the file: ${labels}. Shorten them, or look at them before you send it.`, `Ces réponses peuvent ne pas paraître au complet sur le formulaire, même si elles sont dans le fichier : ${labels}. Raccourcissez-les, ou vérifiez-les avant de l’envoyer.`),
  leftOut: (en: string, fr: string) => w(`This file does not hold everything that the original holds. Left out: ${en}.`, `Ce fichier ne contient pas tout ce que contient l’original. Laissé de côté : ${fr}.`),
  linkLost: w("In a paragraph that you changed, a link or a piece of code is now plain words.", "Dans un paragraphe que vous avez modifié, un lien ou un bout de code n’est plus que du texte."),
  slideComments: w("The comments on a slide stay with the original slide. They are not on its copy.", "Les commentaires d’une diapositive restent sur la diapositive d’origine. Ils ne sont pas sur sa copie."),
  notMarked: w("There is no original Word file to compare with. The changes are not marked.", "Il n’y a pas de fichier Word d’origine à comparer. Les changements ne sont pas marqués."),
} as const;

/** What stays in the Word file, and its name where it is missing. */
export const STAYS: ReadonlyArray<readonly [Bilingual, Bilingual]> = [
  [warn.headers, w("the header and footer", "l’en-tête et le pied de page")],
  [warn.notes, w("the footnotes", "les notes de bas de page")],
  [warn.boxes, w("the text boxes, charts and drawings", "les zones de texte, les graphiques et les dessins")],
  [warn.equations, w("the equations", "les équations")],
  [warn.objects, w("the objects from other programs", "les objets d’autres logiciels")],
  [warn.oddPictures, w("some pictures", "certaines images")],
  [warn.linkedPictures, w("the pictures that are only linked", "les images qui ne sont que des liens")],
];

/** What a PDF for others leaves out, and its name where it is missing. */
export const HIDDEN = {
  slides: w("the hidden slides", "les diapositives masquées"),
  sheet: w("the hidden sheets", "les feuilles masquées"),
  notes: w("the speaker notes", "les notes du présentateur"),
} as const;

export const SHEET_NOTES: Record<string, Bilingual> = {
  truncated: warn.longFile,
  merged: w("Merged cells are shown as separate cells. They stay merged in the file.", "Les cellules fusionnées sont affichées séparément. Elles restent fusionnées dans le fichier."),
  pivot: w("This file has a pivot table. Here it is a plain table that does not update.", "Ce fichier contient un tableau croisé dynamique. Ici, c’est un simple tableau qui ne se met pas à jour."),
  pictures: w("The pictures stay in the file but are not shown here.", "Les images restent dans le fichier, mais ne sont pas affichées ici."),
  hidden: w("This file has hidden sheets. They are shown here.", "Ce fichier contient des feuilles masquées. Elles sont affichées ici."),
  blocked: w("A formula that reaches outside the file was not run.", "Une formule qui cherche des données hors du fichier n’a pas été exécutée."),
  uncalculated: w("Some formulas could not be calculated here. They stay in the file.", "Certaines formules n’ont pas pu être calculées ici. Elles restent dans le fichier."),
  charts: w("Some charts are of a kind that cannot be shown here.", "Certains graphiques sont d’un type qui ne peut pas être affiché ici."),
  shapes: w("Shapes, filters or links to other files are not shown here and can be lost when you save.", "Les formes, les filtres ou les liens vers d’autres fichiers ne sont pas affichés ici et peuvent être perdus à l’enregistrement."),
};

/** What an Excel file loses when it is saved with rows or columns in other places. */
export const SHEET_LOSSES: Record<string, Bilingual> = {
  apart: w("Some merged cells were separated, so that every value stays.", "Des cellules fusionnées ont été séparées pour garder toutes les valeurs."),
  table: w("A table of this file lost its style and its filter, but none of its cells.", "Un tableau de ce fichier a perdu son style et son filtre, mais aucune de ses cellules."),
  array: w("A formula that filled several cells now fills only the first one.", "Une formule qui remplissait plusieurs cellules ne remplit plus que la première."),
};

export const SLIDE_NOTES: Record<string, Bilingual> = {
  boxes: w("Some slides have several boxes. Their words are grouped here in two columns.", "Certaines diapositives ont plusieurs zones. Leur texte est regroupé ici en deux colonnes."),
  charts: w("Some charts are of a kind that cannot be shown here. They stay in the file.", "Certains graphiques sont d’un type qui ne peut pas être affiché ici. Ils restent dans le fichier."),
  pictures: w("The pictures stay in the file but are not shown here.", "Les images restent dans le fichier, mais ne sont pas affichées ici."),
  drawings: w("Drawings, videos and grouped shapes stay in the file but are not shown here.", "Les dessins, les vidéos et les formes groupées restent dans le fichier, mais ne sont pas affichés ici."),
  animations: w("The animations stay in the file but are not shown here.", "Les animations restent dans le fichier, mais ne sont pas affichées ici."),
};

/** A PDF form that is read, and cannot be filled in. */
export const FORM_NOTES: Record<string, Bilingual> = {
  adobe: w(
    "This form was made for Adobe Reader only. You can read it here, but not fill it in.",
    "Ce formulaire est fait pour Adobe Reader seulement. Vous pouvez le lire ici, mais pas le remplir.",
  ),
  signed: w(
    "This form is signed. A change would cancel the signature, so it cannot be filled in here.",
    "Ce formulaire est signé. Une modification annulerait la signature : il ne peut donc pas être rempli ici.",
  ),
  protected: w("The author of this form does not allow changes. It cannot be filled in here.", "L’auteur de ce formulaire ne permet pas de le modifier. Il ne peut pas être rempli ici."),
  unread: w("The fields of this form could not be read. It cannot be filled in here.", "Les champs de ce formulaire n’ont pas pu être lus. Il ne peut pas être rempli ici."),
};
