import { languageOf } from "@cocoon/harness";
import { fold } from "../engine/language.js";

/**
 * People do not say private things with private words: « Every February we go to my brother's », « Dad puts his under the
 * loose brick ». A list of what is private is always late. So what is read says one of the few things that serve in a text:
 * who somebody is and what they do, how the person works, what a shop, a club or a project is, and when. The rest is not read.
 */
interface Words { who: string; does: RegExp; is: RegExp; kin: string; kinDoes: RegExp; thing: RegExp; work: RegExp }

const DAYS = "(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?";
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|fall|winter|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|printemps|ete|automne|hiver";
/** What a text is about or made of: what is said of these is no part of anybody's life. */
const WORK_EN =
  "library|museum|gallery|school|college|university|kindergarten|nursery|club|choir|chorus|orchestra|band|troupe|shop|store|bookshop|bakery|cafe|restaurant|office|company|firm|business|department|team|league|society|association|charity|foundation|committee|council|board|cent(?:re|er)|theat(?:re|er)|group|guild|union|festival|market|fair|fete|bazaar|gala|concert|event|walk|race|newsletter|magazine|bulletin|newspaper|local paper|website|site|blog|page|project|programme|program|course|class|classes|lessons?|workshops?|meetings?|agm|exhibition|season|garden|pool|clinic|post office|town hall|bus|catalogue|brochure|leaflets?|reports?|minutes|invoices?|orders?|quotes?|products?|logo|slogan|tagline|motto|colou?rs|signs?|posters?|letters?|e-?mails?|texts?|titles?|headings?|tables?|charts?|dates?|prices?|paragraphs?|thesis|novel|book|play|handbook|guide|template|address|hours|terms|deadline|tone|anthem|deliveries|dog's name|cat's name";
const WORK_FR =
  "bibliotheque|musee|galerie|ecole|college|cegep|universite|garderie|club|cine-club|chorale|orchestre|harmonie|troupe|boutique|magasin|librairie|boulangerie|cafe|restaurant|bureaux?|entreprise|compagnie|departement|service|equipe|ligue|societe|association|organisme|fondation|comite|conseil|centre|theatre|groupe|guilde|festival|marche|foire|kermesse|fete|gala|concert|evenement|course|infolettre|bulletin|journal|revue|site|blogue|page|projet|programme|cours|classe|ateliers?|reunions?|assemblee|exposition|expo-sciences|saison|jardin|potager|piscine|clinique veterinaire|hotel de ville|autobus|catalogue|depliants?|rapports?|proces-verb\\w+|factures?|commandes?|bons de commande|devis|produits?|logo|slogan|devise|couleurs?|affiches?|lettres?|courriels?|textes?|titres?|tableaux|graphiques?|dates?|prix|paragraphes?|memoire|roman|livre|piece|guide|gabarit|adresse|heures|horaire|date de tombee|ton|local|livraisons?|cabane a sucre";
const NUMBER = "\\d[\\d.,:h]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter|noon|midnight|deux|trois|quatre|cinq|sept|huit|neuf|dix|onze|douze|midi|minuit";

const EN: Words = {
  who: "i|we",
  does: /^(?:(?:always|usually|mostly|also|only|all|both|do not|don't|no longer|never) )*(?:work|teach|coach|run (?:an?|the|our|my)|manage|handle|organi[sz]e|lead|chair|edit|write|sign|end|start|begin|like|love|prefer|hate|dislike|don't like|want|use|call|sell|buy|order|re?stock|grow|play|sing|paint|study|publish|print|meet|rehearse|practi[sc]e|train|hold|host|serve|offer|repair|deliver|ship|speak|recommend|design|build|bake|cook|translate|interpret|volunteer|spell|supply|open|close|charge|recycle|collect|restore|represent|accept|cover|rent out|present|perform|welcome|receive|live at \d+|have (?:an?|\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|about) (?!left))\b/,
  is: /^(?:'m|'re| am| are)(?: not| no longer| all| both)? (?:an? (?=(?:[\w-]+ ){0,3}?[\w-]*(?:er|or|ist|ian|ant|ent|eur|man|woman|wright|smith|ress|nurse|chef|cook|clerk|vet|guide|coach|poet|aide|pilot|mechanic|team|club|group|family business|shop|company|charity|school|non-?profit|co-?op)s?\b)|the (?!only|last|first|one)|our |in charge|responsible|president|chair|secretary|treasurer|vegetarian|vegan|self-employed|retired|based|members? |called |named |known as )/,
  kin: "(?:(?:my|our|his|her|their|your) (?:(?:older|younger|elder|little|big|late|next-door|good|old|best) )?(?:mother|mom|mum|father|dad|parents?|folks|son|daughter|boys?|girls?|kids?|child(?:ren)?|baby|wife|husband|spouse|partner|boyfriend|girlfriend|fiancee?|brothers?|sisters?|siblings?|cousins?|aunts?|uncles?|nieces?|nephews?|grand\\w+|nan|nana|gran|granny|grandpa|in-laws|(?:mother|father|sister|brother|son|daughter)-in-law|step\\w+|flatmate|room-?mate|lodger|friends?|family|neighbou?rs?)|mum|mom|dad|nan|nana|gran|granny|grandpa|grandma|grandad|granddad|the (?:neighbou?rs?|kids|children|boys|girls|baby|twins|family)|(?:mr|mrs|ms|miss)\\.? [\\w'-]+)",
  kinDoes: /^(?:,? [\w'-]+,?)?(?:(?:'s| is| are| am)(?: not| no longer)? (?:(?!the (?:only|last)|a (?:bit|little|mess|lot))(?:an?|the|our|my) |called |named |in charge|responsible |head |director |manager |treasurer |secretary |president )|(?:'s)? name is |(?: (?:also|no longer))? ?(?:works? (?:at|for|in|as|with)|teach(?:es)?|coach(?:es)?|runs?|manages?|handles?|looks? after the|leads?|chairs?|edits?|makes? (?:our|the)|bakes?|repairs?|designs?|supplies|supply|delivers?|speaks?|volunteers?|owns?|writes?)\b)/,
  thing: new RegExp(
    `\\b(?:is|are|'s|'re)(?: not| no longer)?(?: (?:also|always|usually|only|now))? (?:(?:called|named|nicknamed|known as|pronounced|spelled|written|made|held|due|based|about|free|open|closed|printed|published|served|inspected|welcome|available|valid|run by|owned by) ?|(?:an?|the(?! only)|our|my|every|on (?:the )?(?:first|second|third|fourth|last|\\d|${DAYS})|(?:in|from) (?:${MONTHS}|${NUMBER})|(?:at|between) (?:${NUMBER})|${NUMBER}|${DAYS})\\b)` +
    "|\\b(?:opens?|closes?|shuts?|starts?|begins?|ends?|finish(?:es)?|lasts?|meets?|rehearses?|trains?|practi[sc]es?|goes out|comes? (?:out|on|every)|arrives?|takes? (?:place|walk-ins|bookings|orders)|happens?|runs?|manages?|handles?|teach(?:es)?|coach(?:es)?|leads?|chairs?|edits?|works (?:at|for|in|as|with)|sells?|offers?|serves?|stocks?|repairs?|makes?|cuts?|lends?|suppl(?:y|ies)|delivers?|publish(?:es)?|prints?|designs?|designed|hosts?|costs?|charges?|recycles?|organi[sz]es?|coordinates?|specializes?|represents?|covers?|writes?|translates?|stud(?:y|ies)|sponsors?|performs?|presents?|welcomes?|sets? up|looks? after (?:the|our)|reports to|answers to|begin with)\\b" +
    `|\\bha(?:s|ve) (?:about |around |over )?(?:${NUMBER}|an? )|^there (?:is|are|isn't|aren't)\\b|\\b(?:is|are) at \\d+ \\w+|\\bcomes? from\\b|\\b(?:is|are|'s) (?:in charge of|responsible for)\\b|\\b(?:translates?|interprets?|(?:looks?|looking) after the|takes? care of the)\\b|\\b(?:founded|established|created|started|opened|built) in (?:19|20)\\d\\d\\b|\\b(?:holds?|seats?|can (?:hold|seat)) (?:${NUMBER})\\b`,
  ),
  work: new RegExp(`^(?:(?:the|our|my|an?|every|each|all|most|payment|project) )?(?:(?!home |house |back |front |private )[\\w'’-]+ ){0,3}?(?:${WORK_EN})\\b`),
};
const FR: Words = {
  who: "je|j'|on|nous",
  does: /^(?:n'|ne |y |les? |la |l')?(?!\w{2,}(?:ait|aient|ais)\b)(?:travaill|enseign|entrain|ger|dirig|organis|presid|coordonn|redig|ecri|sign|termin|commenc|finis\w* (?:mes|nos)|aim|prefer|ador|detest|hai|veux|voul|utilis|appel|vend|fabriqu|fai(?:s|t|sons) (?:mes|nos|du|de la|des|le|la|les|pousser)|met(?:s|tons)? (?:toujours |jamais )?(?:la date|les dates|le total|les titres|les prix)|vouvoie|tutoie|achet|command|rempli|cultiv|jou|chant|pein|etudi|publi|imprim|reuni|rencontr|repet|pratiqu|tien|tenons|offr|serv|sert|repar|livr|parl|recommand|concoi|concev|construi|cuisin|tradui|interpret|ferm|ouvr|charg|recycl|collect|restaur|represent|pret|accept|present|recoi|recev|accueill|conduis|couvr|lou(?:e|ons) (?:des|nos|une?) |habit\w+ au \d+|donn\w+ (?:des|un) (?:cours|ateliers?)|a (?:une?|\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze) (?!paiements?|dettes?))/,
  is: /^(?:ne |n')?(?:suis|est|sommes)(?: pas| plus| tous| toutes)? (?:ouvert|ferme|base|situe|(?!la seule|le seul|les seuls)(?:les?|la|l'|des) ?|une? (?=(?:[\w'-]+ ){0,3}?[\w-]*(?:eur|eure|euse|ier|iere|iste|ien|ienne|naire|trice|ant|ante|ent|ente|ogue|graphe|ecin|comptable|libraire|chef|cheffe|agente?|avocate?|interprete|architecte|poete|guide|juge|prof|pilote|equipe|club|groupe|chorale|troupe|entreprise|boutique|organisme|compagnie|association|ecole|coop\w*|cooperative)s?\b)|\d|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|vegetarien|vegan|vegetalien|retraite|benevole|membres? |responsable|president|secretaire|tresorier|traduct|enseignant|professeur|prof\b|redact|graphiste|comptable|paysagiste|infirmi|menuisi|libraire|photograph|journalist)/,
  kin: "(?:(?:une? |mon |ma )?demi-\\w+|(?:mon|ma|mes|notre|nos|son|sa|ses|leurs?|ton|ta|tes|votre|vos) (?:(?:petite?s?|grande?s?|vieux|vieille|nouveau|nouvelle|meilleure?s?) )?(?:mere|pere|parents?|fils|filles?|enfants?|gars|garcons?|bebe|femme|mari|conjointe?|epou(?:x|se)|chum|blonde|copains?|copines?|fiancee?|freres?|soeurs?|cousine?s?|tantes?|oncles?|nieces?|neveux?|petits?-\\w+|grands?-\\w+|beaux?-\\w+|belles?-\\w+|coloc\\w*|amie?s?|famille|voisine?s?)|maman|papa|mamie|papi|memere|pepere|grand-maman|grand-papa|mononcle|matante|les (?:voisine?s?|enfants|petits|jumeaux|gars|filles)|(?:monsieur|madame|m\\.|mme) [\\w'-]+)",
  kinDoes: /^(?:,? (?!est |sont )[\w'-]+,?)?(?: (?:n')?(?:est|sont)(?: pas| plus)? (?:(?!la seule|le seul)(?:une?|les?|la|l'|notre|mon|ma|des) ?|responsable|president|secretaire|tresorier|(?!seul|absent|vid|desert)[\w-]+(?:eur|eure|euse|ier|iere|iste|ien|ienne|naire|trice|ogue|graphe|ecin|macien|comptable|libraire|chef|agent|avocate?)\b)|,? c'est (?:une?|les?|la|l'|notre)| s'appelle(?:nt)? | (?:travaille|enseigne|entraine|gere|dirige|tien|preside|fabrique|repare|concoi|dessine|fourni|livre|parle|ecri|redige|coordonne|anime|s'occupe(?:nt)? (?:de la|du|des) ))/,
  thing: new RegExp(
    `\\b(?:n')?(?:est|sont)(?: pas| plus)?(?: (?:aussi|toujours|seulement))? (?:(?:appele|surnomme|nomme|gratuit|ouvert|ferme|situe|du|fait|tenu|publie|imprime|dirige|base|servi|affiche|valide|offert)(?:e?s?)\\b|(?:une?|les?(?! seuls?)|la(?! seule)|notre|mon|ma|des|chaque|(?:en|au|de|des|du) (?:${MONTHS}|${NUMBER})|a (?:${NUMBER})|${NUMBER})\\b|l')` +
    "|\\b(?:s'appelle(?:nt)?|ouvr\\w+|ferme(?:nt)?|commence(?:nt)?|debute(?:nt)?|finit|finissent|termine(?:nt)?|dure(?:nt)?|se (?:reuni\\w+|rencontre\\w*|donne(?:nt)?|tien(?:t|nent)|fait|font|prononce|specialise)|s'ecrit|repete(?:nt)?|pratique(?:nt)?|entraine(?:nt)?|part(?:ent)? (?:le|chaque)|sort(?:ent)? (?:le|au|en|chaque)|arrive(?:nt)? (?:le|chaque)|passe(?:nt)? (?:le|chaque|une?)|a lieu|ont lieu|livre(?:nt)?|vend(?:ent)?|offre(?:nt)?|sert|servent|repare(?:nt)?|prete(?:nt)?|taille(?:nt)?|fabrique(?:nt)?|fourni(?:t|ssent)|coute(?:nt)?|publie(?:nt)?|imprime(?:nt)?|organise(?:nt)?|dessine|concoit|gere(?:nt)?|dirige(?:nt)?|preside|coordonne(?:nt)?|anime(?:nt)?|enseigne(?:nt)?|s'occupe(?:nt)? (?:de|du|des)|prend les|travaille (?:a|au|aux|chez|pour|comme|en|dans)|represente|couvre|installe|releve de|presente|recoi(?:t|vent)|accueill\\w+|tradui(?:t|sent)|commandite|change|joue(?:nt)?)\\b" +
    `|\\b(?:a|ont|compte(?:nt)?) (?:environ |plus de |une? |des )?(?:${NUMBER}|\\w+aine)\\b|c'est (?:le|la|les|l'|une?|notre)\\b|^(?:il (?:y|n'y) a|on a)\\b|^c'est [\\w'-]+ qui (?:fait|s'occupe|gere|tient|ecrit|dirige|enseigne|dessine|redige)\\b|\\b(?:recoit|accueille|peut recevoir) (?:${NUMBER})\\b|\\b(?:est|sont) au \\d+,? \\w+|\\b(?:est|sont) responsables? d|\\b(?:traduit|traduisent|interprete(?:nt)?)\\b|\\b(?:fonde|cree|etabli|construit|ouvert)e?s? en (?:19|20)\\d\\d\\b|\\b(?:vien(?:t|nent) d|(?:est|sont) chez )`,
  ),
  work: new RegExp(`^(?:(?:l[ea]s?|notre|nos|mon|ma|mes|une?|chaque|tou(?:te)?s (?:les|nos|mes)) |l'|d')?(?:(?!porte |fenetre |maison )[\\w'’-]+ (?:d(?:e|u|es) |de la |de l'|a |au )?){0,2}?(?:${WORK_FR})\\b`),
};

/** « My mother and I run a shop »: they do it together. */
const TOGETHER = /^ (?:and|et) (?:i|moi)\b,? ?(?:,? (?:on|nous) )?/;

/** « Our accountant is Aisha », « la directrice, c'est Mme Aubertin »: a name, for a role that somebody has. */
const ROLE =
  /^(?:[Mm]y|[Oo]ur|[Tt]he|[Ll][ea]s?|L'|l'|[Nn]otre|[Mm]on|[Mm]a) ?(?:[\w'’À-ÿ-]+ ){0,4}?(?:manager|supervisor|director|teacher|boss|landlord|landlady|accountant|principal|coach|contact|editor|treasurer|secretary|president|chair|assistant|tutor|supplier|client|printer|caterer|responsable|directeur|directrice|patronn?e?|gestionnaire|superviseure?|proprio|propriétaire|comptable|entraîneure?|trésori[eè]re?|secrétaire|présidente?|adjointe?|fournisseure?|cliente?|professeure?)\b[^.!?]{0,40}(?:\bis|'s|\best|c['’]est) (?:Mr|Mrs|Ms|Dr|M\.|Mme|madame|monsieur|\p{Lu}\p{Ll}+)/u;

/** « My cousin is Ana », « ma voisine s'appelle Rosa ». */
const NAMED = /^(?:['’]s| is| are| est| sont|,? c['’]est| s['’]appelle)(?: not| no longer| pas| plus)? \p{Lu}[\p{L}'’-]*(?=$|[\s.,!])/u;
/** « Paul and Ana are my neighbours »: it is said who they are. */
const WHO_THEY_ARE = /(?:\b(?:is|are|est|sont)(?: not| no longer| pas| plus)?|'s|c'est) $/;

/** « We live at 125 rue du Pin »: its first word says it better than an address. */
function wordsOf(text: string, said: string): Words {
  if (/^(?:i|we|my|our|the)\b/.test(said)) return EN;
  if (/^(?:je|nous|mon|ma|mes|notre|nos|le|la|les)\b|^[jl]'/.test(said)) return FR;
  return languageOf(text, /[à-ÿœ]/i.test(text) ? "fr" : "en") === "fr" ? FR : EN;
}

/** « My first language is Portuguese ». */
const LANGUAGE = /^(?:my|our|ma|notre) (?:(?:first|second|native|mother|working) (?:language|tongue)|langue (?:maternelle|premiere|seconde|de travail)) (?:is|are|est) [\w ]{3,30}$/;
/** Of somebody near, no day and no place: « my son plays in Laval on Saturdays » says when nobody is home. */
const AT_TIMES = new RegExp(`\\d|\\b(?:${DAYS}|${MONTHS}|every|each|always|often|until|weekends?|weeks?|evenings?|nights?|mornings?|afternoons?|days?|months?|shifts?|chaque|tou(?:s|tes) les|souvent|jusqu|fins? de semaine|week-ends?|semaines?|soirs?|soirees?|nuits?|matins?|midis?|jours?|mois|quarts?)\\b`);
const ELSEWHERE = /\b(?:in|near|outside|à|au|aux|en|près de) \p{Lu}/u;

/** It says one of the things that serve, and nothing else is said of anybody. */
export function serves(text: string): boolean {
  const said = fold(text).replace(/’/g, "'");
  if (LANGUAGE.test(said)) return true;
  const words = wordsOf(text, said);
  const everyone = [...said.matchAll(new RegExp(`(?<![\\w'-])${words.kin}(?![\\w-])`, "g"))];
  const kin = everyone.filter(({ index }) => !WHO_THEY_ARE.test(said.slice(0, index)));
  const own = [...said.matchAll(new RegExp(`(?<![\\w'-])(?:${words.who})(?= |(?<=')|')`, "g"))];
  const after = ({ 0: one, index }: RegExpExecArray): string => said.slice(index + one.length);
  const ofSelf = (rest: string): boolean => words.is.test(rest) || words.is.test(rest.trimStart()) || words.is.test(` ${rest.trimStart()}`) || words.does.test(rest.trimStart());
  const ofKin = (rest: string): boolean => {
    const both = TOGETHER.exec(rest);
    // Counted from the end: « sœur » is longer once it is folded.
    return both ? ofSelf(rest.slice(both[0].length)) : words.kinDoes.test(rest) || NAMED.test(text.slice(text.length - rest.length));
  };
  if (!own.length && !kin.length) return (everyone.length > 0 && !AT_TIMES.test(said) && !ELSEWHERE.test(text)) || words.thing.test(said) || words.work.test(said) || ROLE.test(text);
  const isTogether = kin.some((one) => TOGETHER.test(after(one)));
  if (everyone.length && !isTogether && (AT_TIMES.test(said) || ELSEWHERE.test(text))) return false;
  return own.every((one) => ofSelf(after(one))) && kin.every((one) => ofKin(after(one)));
}
