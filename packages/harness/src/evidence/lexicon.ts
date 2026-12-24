import type { Lang } from "../types.js";
import { GLOSSARY } from "./glossary.js";
import { contentWords, stem, words } from "./text.js";

/** Words that ask for the same thing, in both languages: a question finds a text that says it otherwise. */

const SAME = `
deadline due limit limite echeance remettre before
price cost fee charge amount pay paid prix cout tarif frais montant payer coute
phone telephone call number appeler telephoner
manager boss supervisor responsible charge head gestionnaire responsable superviseur patron directeur directrice director
open opening hours schedule ouvert ouverture heures horaire
close closed closing shut ferme fermeture fermer
start begin beginning commence debut debuter commencer
end finish finir fin terminer termine
cancel cancellation annuler annulation annule
refund reimburse remboursement rembourser
address location place where adresse lieu endroit situe
employee staff worker employe personnel travailleur
customer client clientele
car vehicle auto voiture vehicule
buy bought purchase acheter achat
sell sold sales sale vendre vendu vendus vendues vente ventes
increase rise grow augmentation augmenter hausse
decrease drop reduce baisse baisser diminution diminuer reduire
contract agreement contrat entente convention
reason why cause raison motif parce
late delay delayed retard retarde
allowed permitted allow permis autorise permettre
forbidden prohibited banned interdit defendu
required mandatory must obligatoire requis exige
available free left remaining disponible libre restant reste
reserved booked taken reserve reservees occupe
seat seats place places siege sieges
room salle piece local
people person persons attendees participants personnes gens
child children kid enfant enfants
school ecole
road street rue route chemin
water eau
work job travail emploi
meeting reunion rencontre seance
decide decided decision decider
send sent envoyer envoi envoye
deliver delivery shipment livraison livrer expedition
month monthly mois mensuel
year yearly annual annee annuel
week weekly semaine hebdomadaire
day daily jour quotidien journee
size dimensions width height taille largeur hauteur
owner proprietaire
rent lease loyer bail location
risk danger risque hazard
plan project projet
total sum somme overall ensemble
revenue income revenu revenus recettes
expense expenses spend spent spending depense depenses depenser
problem issue probleme enjeu
repair fix reparation reparer
insurance assurance
training formation
safety security securite
`.trim().split("\n").map((row) => row.split(" "));

const groups = new Map<string, string[][]>();
for (const group of [...SAME, ...GLOSSARY.map((e) => [...e.en, ...e.fr].flatMap((term) => (contentWords(term).length === 1 ? contentWords(term) : [])))]) {
  if (group.length < 2) continue;
  for (const word of group) for (const key of new Set([word, stem(word, "en"), stem(word, "fr")])) groups.set(key, [...(groups.get(key) ?? []), group]);
}

/** Stems, in the language of the document, of what a word may be called there. */
export function synonyms(word: string, lang: Lang): string[] {
  const found = [word, stem(word, "en"), stem(word, "fr")].flatMap((key) => groups.get(key) ?? []);
  const own = stem(word, lang);
  return [...new Set(found.flat().flatMap((w) => words(w)).map((w) => stem(w, lang)))].filter((s) => s !== own);
}
