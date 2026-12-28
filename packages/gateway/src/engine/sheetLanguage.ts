import type { LocaleCode, Sheet } from "@cocoon/shared";
import { SMALL_WORDS } from "@cocoon/harness";
import { fold } from "./language.js";

/** Of a sheet that holds almost no sentence: « Renée » and « Café Corner » say nothing of its language, its headings do. */

const set = (list: string): ReadonlySet<string> => new Set(list.split(" "));
/** What people write above their columns, where the two languages differ. */
const HEADINGS: Record<LocaleCode, ReadonlySet<string>> = {
  fr: set("nom noms prenom prenoms produit produits prix montant montants quantite fournisseur fournisseurs depense depenses revenu revenus recettes achat achats vente ventes vendu vendus cout couts frais taxes solde facture factures paiement heure heures jour jours semaine mois annee lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre employe employes salaire taux equipe eleve eleves poste statut remarque remarques adresse ville telephone courriel loyer locataire epicerie trajet motif lieu fin debut paye recu reste ecart moyenne"),
  en: set("name names first last product products item items price prices amount amounts quantity supplier suppliers expense expenses income sale sales sold bought cost costs fee fees tax balance bill bills paid owed hour hours day days week month year monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december employee employees wage rate team student students status address city phone rent tenant groceries trip reason place start end left difference average category details spot weather orders stock"),
};

const isText = (value: unknown): value is string => typeof value === "string" && /\p{L}/u.test(value);
/** « Marché de la Gare », « Renée Caron »: from one capital to the last. */
const NAMES = /\p{Lu}[\p{L}’'-]*(?:(?: (?:de|du|des|la|le|les|et|and|of|the|on)| [dl][’'])* ?\p{Lu}[\p{L}’'-]*)*/gu;

/** The language its headings and its words are in, without its names; the one of the request when they do not say. */
export function languageOfSheets(sheets: readonly Sheet[], request: LocaleCode): LocaleCode {
  const score = { fr: 0, en: 0 };
  const count = (text: string, isHeading: boolean): void => {
    for (const word of text.match(/\p{L}+/gu) ?? []) {
      const plain = fold(word);
      if (/[éèêëàâùûçœîïô]/i.test(word)) score.fr += 1;
      for (const locale of ["fr", "en"] as const) if (SMALL_WORDS[locale].has(plain) || (isHeading && HEADINGS[locale].has(plain))) score[locale] += 1;
    }
  };
  for (const { rows } of sheets) {
    const top = rows.findIndex((row) => row.filter((cell) => isText(cell?.value)).length > 1);
    rows.forEach((row, r) => {
      for (const { value } of row) if (isText(value)) count(r === top ? value : value.replace(NAMES, " "), r === top);
    });
  }
  return score.fr === score.en ? request : score.fr > score.en ? "fr" : "en";
}
