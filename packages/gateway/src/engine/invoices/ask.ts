import { fold } from "../language.js";

const PAPERS = "(?:invoices|receipts|bills|factures|recus|tickets)";
const PAPER = "(?:invoice|receipt|bill|facture|recu|ticket)";
const SHEET = "(?:spreadsheets?|worksheets?|sheets?|excel|xlsx|tables?|tableaux?|tableur|chiffrier|feuilles?)";
const set = (words: string): ReadonlySet<string> => new Set(words.trim().split(/\s+/));

/** Every word of such a request. One that is not here asks for more, and the request gets its ordinary answer. */
const KNOWN = set(`
  put enter list place gather collect compile record log copy extract pull turn convert transform make create build prepare generate give get do organize import export show need want would like could can will you please pls me i we us id ive for help to add have has got let lets just now thanks thank hi hello hey here is are
  mets mettre mettez mettes met regroupe regrouper regroupez regroupes fasses crees entre entrer entrez inscris inscrire inscrivez liste lister listez rassemble rassembler rassemblez reporte reporter reportez copie copier copiez extrais extraire extrayez sors sortir transforme transformer transformez convertis convertir convertissez fais fait faire faites cree creer creez prepare preparer preparez genere generer generez donne donner donnez monte monter montez dresse dresser dressez saisis saisir saisissez importe importer importez ajoute ajouter ajoutez aide aider veux voudrais voudrait voulons aimerais aimerait besoin peux pouvez pourrais pourriez peut tu vous moi nous on stp svp plait merci bonjour salut allo voici ai est sont
  spreadsheet spreadsheets worksheet worksheets sheet sheets excel xlsx table tables tableau tableaux tableur chiffrier feuille feuilles calcul file files document fichier fichiers classeur
  invoice invoices receipt receipts bill bills facture factures recu recus ticket tickets caisse
  date dates seller sellers vendor vendors supplier suppliers store stores merchant merchants company name names number numbers amount amounts subtotal subtotals sub before after tax taxes gst qst hst pst vat tps tvq tvh tvp tva total totals totalled totaled grand sum sums currency
  vendeur vendeurs fournisseur fournisseurs marchand marchands magasin magasins commerce entreprise nom noms numero numeros no montant montants avant apres sous totaux somme sommes devise hors ht ttc
  the these those this that all my our attached enclosed each every one line lines row rows column columns per of from in into on onto as with and a an its their showing containing including at end bottom using out up both them
  les ces ce cette mes nos toutes tous jointe jointes joint joints ci chaque une un ligne lignes rangee rangees colonne colonnes par de des du la le l d j s t dans en sur vers avec et au aux leur leurs son ses sa fin bas contenant incluant comprenant indiquant qui contient il te si que
  new simple clean neat single quick nouvelle nouveau petit seule seul
  two three four five six seven eight nine ten twelve deux trois quatre cinq sept huit neuf dix douze
`);

const COUNT = "(?:\\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|deux|trois|quatre|cinq|sept|huit|neuf|dix|douze)";
const HAS_PAPERS = new RegExp(`\\b(?:${PAPERS}|(?:this|the|each|every|per|attached|chaque|par|cette|la|ce|le|mon|ma|my) (?:attached )?${PAPER})\\b`);
const HAS_SHEET = new RegExp(`\\b${SHEET}\\b`);
const NOT_THIS = [
  // « Make an invoice in Excel » is to write one.
  new RegExp(`\\b(?:an?|une?|new|nouvelle|nouveau|simple|blank) (?:(?:new|simple|nouvelle|nouveau) )?${PAPER}\\b`),
  // « Add them to my sheet » is a change of that sheet.
  new RegExp(`\\b(?:the|this|that|my|our|its|la|le|au|cette|ce|ma|mon|notre|ces|les|mes) (?:(?:excel|same|open|attached|petit|nouvelle|nouveau) )?${SHEET}\\b`),
  // « One line per supplier » adds up what only a person should.
  new RegExp(`\\b(?:per|par|each|every|chaque) (?!${PAPER}\\b|line\\b|row\\b|ligne\\b|rangee\\b|file\\b|fichier\\b|document\\b|une?\\b|one\\b|column\\b|colonne\\b)`),
  // « The invoices from three to five » are some of them.
  new RegExp(`\\b${COUNT} (?:to|and|a|au|et) ${COUNT}\\b`),
];
/** « These 12 invoices ». Any other figure asks for more. */
const HOW_MANY = new RegExp(`\\b\\d{1,3} (?=(?:[a-z]+ )?(?:${PAPERS}|files|fichiers|documents)\\b)`);
const MOST = 400;

/** Is it to put invoices in a new sheet, and nothing else? « Put these invoices in a spreadsheet, with the totals. » */
export function asksForInvoices(request: string): boolean {
  if (request.length > MOST) return false;
  const text = fold(request).replace(/[’‘']/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  return HAS_PAPERS.test(text) && HAS_SHEET.test(text) && !NOT_THIS.some((form) => form.test(text)) && text.replace(HOW_MANY, "").split(" ").every((word) => KNOWN.has(word));
}
