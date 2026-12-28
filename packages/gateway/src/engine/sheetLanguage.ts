import type { LocaleCode, Sheet } from "@cocoon/shared";
import { SMALL_WORDS } from "@cocoon/harness";
import { fold } from "./language.js";

/** Of a sheet that holds almost no sentence: « Renée » and « Café Corner » say nothing of its language, its headings do. */

const set = (list: string): ReadonlySet<string> => new Set(list.split(" "));
/** What people write above their columns, in one language and not in the other: « Stock », « Place » and « Taxes » are in neither list. */
const HEADINGS: Record<LocaleCode, ReadonlySet<string>> = {
  fr: set("nom noms prenom prenoms produit produits prix montant montants quantite fournisseur fournisseurs depense depenses revenu revenus recettes achat achats vente ventes vendu vendus cout couts frais solde facture factures paiement heure heures jour jours semaine mois annee lun mer jeu ven lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre employe employes salaire taux equipe eleve eleves poste statut remarque remarques adresse ville courriel loyer locataire epicerie trajet lieu fin recu reste ecart moyenne"),
  en: set("name names first last product products price prices amount amounts quantity supplier suppliers expense expenses income sale sales sold bought cost costs fee fees tax bill bills paid owed hour hours day days week month year monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december employee employees wage rate student students address city phone rent groceries reason start end left average category weather orders"),
};

/** Small words that the other language writes too: « No », « Email », « Mon » for Monday, « Comment ». */
const SHARED = set("a an but comment email me mon no on or par phrase phrases plus pour show slides sort we");
/** « 3 mai », below the headings. An English month there proves less: some programs write their dates in English. */
const FRENCH_DATE = /\d(?:er)? (?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)(?!\p{L})/giu;

const isText = (value: unknown): value is string => typeof value === "string" && /\p{L}/u.test(value);
/** « Marché de la Gare », « Renée Caron »: from one capital to the last. */
const NAMES = /\p{Lu}[\p{L}’'-]*(?:(?: (?:au|aux|de|du|des|la|le|les|et|and|of|the|on)| [dl][’'])* ?\p{Lu}[\p{L}’'-]*)*/gu;

/** The language its headings and its words are in, without its names; the one of the request when they do not say. */
export function languageOfSheets(sheets: readonly Sheet[], request: LocaleCode): LocaleCode {
  const score = { fr: 0, en: 0 };
  const count = (text: string, isHeading: boolean): void => {
    for (const word of text.match(/\p{L}+/gu) ?? []) {
      const plain = fold(word);
      const isAccented = /[éèêëàâùûçœîïô]/i.test(word);
      if (isAccented) score.fr += 1;
      // « Thé » is not « the », nor « à » the article « a ».
      for (const locale of isAccented ? (["fr"] as const) : (["fr", "en"] as const)) if ((SMALL_WORDS[locale].has(plain) && !SHARED.has(plain)) || (isHeading && HEADINGS[locale].has(plain))) score[locale] += 1;
    }
  };
  for (const { rows } of sheets) {
    const top = rows.findIndex((row) => row.filter((cell) => isText(cell?.value)).length > 1);
    rows.forEach((row, r) => {
      for (const { value } of row) {
        if (!isText(value)) continue;
        count(r === top ? value : value.replace(NAMES, " "), r === top);
        if (r !== top) score.fr += value.match(FRENCH_DATE)?.length ?? 0;
      }
    });
  }
  return score.fr === score.en ? request : score.fr > score.en ? "fr" : "en";
}
