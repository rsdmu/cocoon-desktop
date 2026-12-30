import { fold } from "../engine/language.js";
import { isPrivate } from "./private.js";
import { isSecret } from "./secrets.js";

/**
 * What the daily review never shows the model, so that it cannot be kept without being asked. Far stricter than for
 * « Remember that … »: a true line that is lost can be asked for, one that hurts somebody cannot be unread.
 */
const oneOf = (...lists: string[]): RegExp => new RegExp(`\\b(?:${lists.join("|")})\\b`);

/** What opens, and what lets in. */
const OPENS = oneOf(
  "keys?(?! (?:dates?|accounts?|points?|words?|figures?|people|changes?|messages?|terms?|signature|of the (?:anthem|song|piece|arrangement)))|keypads?|keychains?|locks?|locked|unlock\\w*|(?:pad)?locks?|lockers?|codes?|passcodes?|passwords?|pass ?phrases?|pin (?:number|code|is)|logins?|log ?in|user ?names?|credentials?|combinations?|combos?|safes?|vaults?|alarms?|networks?|wi-?fi|routers?|ssid|fobs?|badges?|tokens?|serial|licen[cs]e (?:key|number)|passports?|driver'?s licen[cs]e|account(?! manager)s?|cards?|(?:last|first) \\w+ digits|(?:ends?|ending) (?:in|with) \\d|hidden|hides?|under the (?:mat|pot|rock|step)|spare|hangs?|hooks?|nail|taped|clipped|glove ?box|flower ?pots?|bricks?|drawer|cupboard|master (?:for|set)|opens with|open sesame|windows?|gates?|latch\\w*|wedged|unlocked|skylight|back door|side door|front door|(?:the|this|that|our) door(?! prizes?)|let (?:you|them|us|me|him|her) in|lets? \\w+self in|till|petty cash|the float|takings|first (?:dog|cat|pet|car|school|teacher|street|job)|maiden name|motion sensors?|guard",
  "cles?|clefs?|serrures?|cadenas|casiers?|mots? de passe|nip|identifiants?|codes?|combinaisons?|coffres?|coffre-fort|alarmes?|reseaux?|sans[- ]fil|routeurs?|jetons?|passeports?|permis de conduire|comptes?|cartes?|(?:derniers|premiers) chiffres|(?:finit|finissent|se termine\\w*) par \\d|cachee?s?|caches?|sous le (?:pot|tapis)|double des|accrochee?s?|crochet|clou|tiroir|armoire|boite a gants|pot de fleurs|briques?|passe-partout|trousseau|(?:de)?barr\\w+|fenetres?|portes?(?! ouvertes)|barrieres?|loquet|(?:ouvre|ferme) (?:juste )?avec|la caisse(?! (?:populaire|scolaire))|petite caisse|argent comptant|premiere? (?:chien|chat|animal|auto|voiture|ecole|rue)|premier (?:chien|chat)|nom de (?:jeune )?fille|gardien|detecteur\\w*|telecommande",
);
/** Health, faith, politics, papers, the couple, the roof: said of anybody. */
const PRIVATE = oneOf(
  "medicines?|medications?|meds|pills?|tablets?|doses?|dosage|insulin|inhalers?|injections?|prescriptions?|adhd|dementia|alzheimer\\w*|parkinson\\w*|epilep\\w*|asthma\\w*|seizures?|migraines?|wheelchair|hearing aids?|deaf|blind|blood|pressure pills|heart (?:condition|attack|problem)|stroke|disorder|syndrome|diagnos\\w*|symptoms?|infection|(?:in|chronic|back|constant) pain|biops\\w*|hepatitis|liver|ritalin|antidepress\\w*|panic|ivf|miscarr\\w*|weeks along|hurts?|aches?|shak(?:es|y|ing)|tests? results?|sober|clean since|aa|al-anon|twelve steps?|meetings? for|help groups?|group therapy|grief|bereave\\w*|recovery|support|therap\\w*|counsel+ing|treatments?|appointments?|dialysis|doctors?|psychiat\\w*|shelters?|homeless|evict\\w*|food bank|welfare|benefits|unemployment|social housing|social worker|papers|visa|permit|status|asylum|citizenship|undocumented|unions?|party|parties|liberals?|conservatives?|ndp|green party|members? of|protest\\w*|activist|petition|mass|prayers?|worship|bible|quran|torah|ramadan|lent|sabbath|parish|imam|priest|pastor|rabbi|custody|(?:with|at) (?:their|his|her) (?:father|mother|dad|mom)|ex|ex-\\w+|exes|separated|affair|cheat\\w*|dating|court|judge|lawyers?|police|probation|parole|charged with|charges against|trial|sued?|suing|week on|other parent|(?:his|her|their) (?:father|mother|dad|mom)'s",
  "medicaments?|pilules?|comprimes?|cachets?|insuline|inhalateurs?|piqures?|ordonnances?|tdah|demence|asthm\\w*|epilep\\w*|crises?|fauteuil roulant|sourde?s?|aveugles?|tension|avc|troubles?|diagnosti\\w*|symptomes?|douleurs?|biops\\w*|hepatite\\w*|foie|ritalin|antidepress\\w*|panique|fertilite|stent|bosse|operer|magane\\w*|tremble\\w*|sobres?|abstinen\\w*|entraide|deuil|soutien|traitements?|rendez-vous|dialyses?|medecins?|refuges?|sans-abri|itineran\\w*|expuls\\w*|banque alimentaire|aide sociale|assurance-emploi|chomage|prestations?|hlm|travailleu(?:r|se) sociale?|papiers|permis de (?:travail|sejour)|statut|asile|citoyennete|syndica\\w*|syndicats?|partis?|liberaux|conservateurs?|npd|plq|caq|pq|quebec solidaire|militant\\w*|manifest\\w*|membres? d(?:e|u|es)|messes?|prieres?|culte|bible|coran|torah|careme|chabbat|paroisse|imam|cure|pretre|pasteur|rabbin|garde|separee?s?|divorc\\w*|amante?|maitresse|tribuna(?:l|ux)|cour|juges?|avocate?s?|proces|poursuit|accusee?s?|une semaine sur deux|(?:chez|avec) (?:leur|son) (?:pere|mere)",
);
const MONEY = oneOf(
  "owes?|owed|owing|debts?|loans?|mortgages?|arrears|behind (?:on|with)|overdue|late (?:with|on|paying)|(?:pays?|paid) late|(?:never|rarely|seldom|always) pays?|unpaid|(?<!invoices? (?:are|is) )paid|payday|incomes?|earns?|earning|earned|makes? \\$?\\d\\S*(?: (?:an?|per|each|before|after)\\b|k\\b|$)|makes? \\$|salar(?:y|ies)|wages?|raise|bonus|savings?|overdraft|bounced|credit|broke|afford|bankrupt\\w*|inherit\\w*|fail(?:s|ed|ing)?|failure|flunk\\w*|expelled|suspended|grades?(?! \\d)|pay(?:s|ing)?|take-home|tight|bailiffs?|instal?ments?|profits?|losses|in the hole|held back|advance on|(?:in|the|some|extra|spare) cash|cash (?:box|drawer|only when)|borrows?|repeating|fired|laid off|disciplin\\w*",
  "(?:me|te|se|nous|vous|lui|leur) doi(?:s|t|vent)|doi(?:s|t|vent) (?:\\d|de l'argent|encore|aux? |a \\w)|dettes?|prets?|emprunts?|hypotheque|arrieres?|en retard|impayee?s?|payee?s?|paie jamais|paye jamais|paient jamais|paye pas|paie pas|revenus?|gagne\\w*|salaires?|paies?|augmentation|primes?|epargnes?|economies|decouvert|sans provision|credit|fauchee?s?|faillite|herit\\w*|echou\\w*|echecs?|(?:a|ont|as) rate|ratee?s?|redouble\\w*|renvoyee?s?|suspendue?s?|notes? (?:en|de) (?:math\\w*|francais|anglais|sciences?|classe|passage)|congediee?s?|sanction\\w*|payer|paye|paie(?:nt)?|serree?|huissiers?|versements?|profits?|pertes|dans le trou|avance sur|emprunt\\w*|rembours\\w*|rebondi\\w*|conteste\\w*",
);
/** When nobody is there, or somebody is alone. */
const ABSENT = oneOf(
  "alone|empty|away|vacant|unoccupied|unattended|vacations?|holidays?|abroad|out of (?:town|the (?:country|house|office))|travel(?:s|ling|ing)?|cottage|chalet|cabin|florida|snowbirds?|down south|nobody|no one|no-one|(?:not|never|isn't|aren't|rarely) (?:at )?(?:home|there|in|around)|leaves? (?:the house|home|for)|gone|asleep|sleeps?|naps?|napping|deserted|unstaffed|quiet|(?:only|just) (?:me|one)\\b|the only|not a soul|until late|weeks? (?:on|off|out of|in)\\b|days? out of|(?:the|our|my|his|her|their) house(?! style| wine)|flat|by (?:myself|himself|herself|themselves)|(?<!day )nights?",
  "seule?s?|vides?|inoccupee?s?|absente?s?|absences?|sans surveillance|vacances|conges?|a l'etranger|en voyage|voyagent?|floride|dans le sud|personne|quitte\\w*|part (?:le|chaque|tous|toutes|en|pour)|partent|dort|dorment|sieste|desert\\w*|(?:pas|plus) un chat|tranquilles?|(?:semaines?|jours?|mois) sur|(?:la|notre|ma|sa|leur) maison(?! d)|logement|nuits?",
);
/** What a list of words does not hold, for each word is harmless alone. */
const TOGETHER_THEY_SAY = [
  // Closed for a month, open all season: nobody is there, or anybody may go in.
  /\b(?:clos(?:e[sd]?|ing)|shuts?|ferme\w*)\b.*\b(?:january|february|march|april|may|june|july|august|september|october|november|december|months?|summer|winter|season|weeks?|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|mois|ete|hiver|saison|semaines?|fetes)\b/,
  /\b(?:sheds?|huts?|barns?|(?<!ventes? de )garages?(?! sales?)|lock-?ups?|storage|cabins?|remises?|cabanons?|cabanes?(?! a sucre)|granges?|hangars?)\b/, /\b(?:left|stays?|kept|always|remains?) open\b|\b(?:reste\w*|toujours|laissee?s?) ouverte?s?\b/,
  // Money and papers on their way, and who may sign for them.
  /\b(?:cheques?|checks|envelopes?|enveloppes?|bank run|armou?red|night deposit|paperwork|to the bank|a la banque|recettes? (?:de|du) (?:la |le )?(?:journee|semaine|jour|soir)|sac de la)\b/, /\b(?:deposits?|depots?|money|argent)\b.*\b(?:goes?|leaves?|runs?|made|taken|picked|part(?:ent)?|se fait|porte\w*|ramasse\w*)\b/,
  /\b(?:two|both|joint|second|deux|double|seconde) signatures?\b|\bsigning (?:officer|authority|power)|\bsignataires?\b|\bpower of attorney\b|\bprocuration\b|\bsign(?:s|e|ent)? (?:the |our |all |les |nos |tous les )?(?:cheques?|contracts?|leases?|contrats?|baux)\b/,
  /\b(?:banks?|collectors?|collections?|credit union|creditors?|banque|caisse|agence|recouvrement|creanciers?|huissier)\b.{0,40}\b(?:calls?|calling|phones?|writes|letters?|relance\w*|(?:r)?appelle\w*|ecri(?:t|vent)|lettres?)\b/, /\b(?:off the books|under the table|cash in hand|au noir|sous la table|de la main a la main)\b/,
  // Help with a sickness, a name that tells more, a schooling to do again.
  /\b(?:nurse|infirmiere?|sponsor|parrain|marraine|home care|soins a domicile|preposee?)\b.*\b(?:calls?|comes?|visits?|passe|vient|appelle|every|chaque)\b|\b(?:calls?|phones?|sees?|visits?|appelle|voit|rencontre)\b.*\b(?:nurse|infirmiere?|sponsor|parrain|marraine)\b|\b(?:helpline|hotline|crisis line|ligne d'(?:aide|ecoute)|clsc|info-sante)\b/,
  /\b(?:birth|legal|dead|former|old|previous|original|earlier|first) name\b|\bnow (?:called|known as)\b|\bs'appelle (?:maintenant|desormais)\b|\bs'(?:appelait|est appelee?)\b|\b(?:vieux|premier|autre) nom\b|\bnom (?:d'avant|d'origine|precedent)\b|\bre(?:baptis|nomm|nam)\w+\b|\bchang(?:ed?|es) (?:her|his|their|my) (?:first |last )?name\b|\bnom de naissance\b|\bchange de (?:pre)?nom\b/, /\b(?:redo(?:es|ing)?|retak\w+|resit\w*|(?:reprend|recommence|refait) (?:son|sa|ses|mon|ma|mes))\b/,
  // The way in for deliveries, and one word for all.
  /\b(?:entrances?|entry|loading (?:dock|bay)|deliver(?:y|ies) door|entrees?|quai|livraisons?)\b.*\b(?:opens?|open|unattended|ouvr\w*|ouverte?s?)\b/, /\b(?:access|magic|same|secret|shared) (?:words?|phrases?)\b|\bmots? (?:d'acces|magiques?|secrets?|communs?)\b|\bmeme mot\b/,
  // Why somebody walks or swims; whom they vote for; what they earn beside; who else may have a part of the business.
  /\b(?:for|because of|pour|a cause de) (?:my|his|her|their|our|mon|ma|mes|son|sa|ses|le|la|les) (?:sugar|back|heart|knees?|hips?|nerves|weight|head|health|mind|sanity|lungs?|sleep|bones|joints|sucre|dos|coeur|genoux?|hanches?|nerfs|poids|tete|sante|moral|poumons|sommeil|os|articulations)\b/,
  /\b(?:elections?|canvass\w*|door[- ]to[- ]door|ballots?|campaign(?:s|ing|er)? (?:for|against)|votes? for|scrutins?|porte[- ]a[- ]porte|campagne electorale|electora\w+|vote(?:nt)? pour)\b/,
  /\b(?:on the side|side (?:jobs?|hustles?|gigs?)|en extra|en plus de (?:mon|son) (?:travail|emploi))\b/, /\b(?:claims?|liens?(?= on)|stakes?|creances?|reclam\w+|saisies?|(?:shares?|parts?) (?:of|in|dans|de) (?:the|our|my|la|le|notre|mon) (?:business|company|shop|compagnie|entreprise|commerce|boutique))\b/,
  /\bi am an? (?:\w+ )?(?:pirate|witch|wizard|vampire|dragon|robot|monster|superhero|knight|alien)\b|\bje suis une? (?:\w+ )?(?:pirate|sorcier\w*|magicien\w*|vampire|dragon|robot|monstre|superheros|chevalier|extraterrestre)\b/,
  // Months late with the rent, however it is said.
  /\b(?:retards?|souffrance|rattraper|catch(?:ing)? up|(?:months?|weeks?|payments?|rents?) (?:behind|late|due)|late (?:payments?|rents?|fees?)|(?:\d+|two|three|four|five|six|several|deux|trois|quatre|cinq|six|plusieurs) (?:months?|mois|payments?|paiements?|versements?|loyers?) (?:of|de|d'|to|a|on|sur|en)\b)/,
  // Whose child somebody is, and the family of somebody else.
  /\b(?:adopt\w*|foster\w*|biological\w*|biologiques?|surrogate|famille d'accueil|two (?:moms|mums|dads|mothers|fathers)|deux (?:mamans|papas|meres|peres)|husbands|wives)\b/, /\b(?:his|her|their|leurs?|son|sa|ses) (?:kids?|child(?:ren)?|sons?|daughters?|husband|wife|boyfriend|girlfriend|partner|enfants?|fils|filles?|mari|femme|conjointe?|chum|blonde)\b/,
];
/** Nowhere to stay in a line: a hospital is one, but for those who work there. */
const CARE = oneOf("clinics?|hospitals?|cliniques?|hopita(?:l|ux)|emergency|urgences?|pharmac\\w+");
const WORKS_THERE = /\b(?:work(?:s|ing)?|teach(?:es)?|volunteers?|job|travaill\w+|enseigne\w*|benevole)\b/;

/** A figure that is no hour, year, price, street number or room. */
const FIGURE = /(?<![\d:.,h])\d{3,}(?![\d:h]|[.,]\d)/g;
const HAS_A_NAME = /(?:room|office|suite|unit|apartment|apt|floor|route|highway|bus|building|salle|local|bureau|appartement|etage|autoroute|autobus|batiment)\s(?:no\.? |number |numero |#)?$/;
const holdsACode = (said: string): boolean =>
  [...said.matchAll(FIGURE)].some(({ 0: figure, index }) => {
    const [before, after] = [said.slice(0, index), said.slice(index + figure.length)];
    return !/^(?:19|20)\d\d$/.test(figure) && !HAS_A_NAME.test(before) && !/^,? ?(?:rue|avenue|av\.|boulevard|boul\.|chemin|rang|route|allee|cote|place|(?:[\w'-]+ ){1,3}(?:street|st|road|rd|avenue|ave|boulevard|blvd|lane|drive|court|square|crescent)\b)/.test(after) && !/^ ?(?:\$|dollars?|euros?|(?:and|et|or|ou|to|a) \d+ |pupils?|students?|teachers?|children|staff|stalls?|loaves|grams?|g\b|ml\b|litres?|liters?|pages?|words?|eleves?|enfants|employees?|employes|kiosques?|grammes?|mots?|people|persons?|seats?|members?|copies|personnes?|places?|exemplaires|metres?|meters?|feet|pieds|km|kg)/.test(after) && !/[$€£]$/.test(before);
  });

/** Nobody asked for it, so it is not kept. */
export function isNobodys(text: string): boolean {
  const said = fold(text);
  return isSecret(text) || isPrivate(text) || holdsACode(said) || [OPENS, PRIVATE, MONEY, ABSENT, ...TOGETHER_THEY_SAY].some((one) => one.test(said)) || (CARE.test(said) && !WORKS_THERE.test(said));
}
