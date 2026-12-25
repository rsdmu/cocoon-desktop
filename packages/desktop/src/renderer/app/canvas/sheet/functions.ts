import { SUPPORTED_FUNCTIONS, type LocaleCode } from "@cocoon/shared";

interface Help { fr: string; args: { en: string; fr: string }; line: { en: string; fr: string } }

const help = (fr: string, en: string, frArgs: string, line: string, frLine: string): Help =>
  ({ fr, args: { en, fr: frArgs }, line: { en: line, fr: frLine } });

/** Names of Excel in both languages: either one can be typed. */
const HELP: Record<string, Help | undefined> = {
  SUM: help("SOMME", "range, …", "plage; …", "Adds numbers", "Additionne des nombres"),
  AVERAGE: help("MOYENNE", "range, …", "plage; …", "The average of numbers", "La moyenne de nombres"),
  MIN: help("MIN", "range, …", "plage; …", "The smallest number", "Le plus petit nombre"),
  MAX: help("MAX", "range, …", "plage; …", "The largest number", "Le plus grand nombre"),
  MEDIAN: help("MEDIANE", "range, …", "plage; …", "The number in the middle", "Le nombre du milieu"),
  PRODUCT: help("PRODUIT", "range, …", "plage; …", "Multiplies numbers", "Multiplie des nombres"),
  COUNT: help("NB", "range, …", "plage; …", "How many numbers there are", "Combien il y a de nombres"),
  COUNTA: help("NBVAL", "range, …", "plage; …", "How many cells are filled", "Combien de cellules sont remplies"),
  IF: help("SI", "test, if true, if false", "test; si vrai; si faux", "One value or another, after a test", "Une valeur ou une autre, selon un test"),
  IFERROR: help("SIERREUR", "value, if error", "valeur; si erreur", "Another value when there is an error", "Une autre valeur s’il y a une erreur"),
  AND: help("ET", "test, …", "test; …", "True when every test is true", "Vrai si tous les tests sont vrais"),
  OR: help("OU", "test, …", "test; …", "True when one test is true", "Vrai si un des tests est vrai"),
  NOT: help("NON", "test", "test", "True when the test is false", "Vrai si le test est faux"),
  IFS: help("SI.CONDITIONS", "test, value, …", "test; valeur; …", "The value of the first true test", "La valeur du premier test vrai"),
  ISBLANK: help("ESTVIDE", "cell", "cellule", "True when a cell is empty", "Vrai si une cellule est vide"),
  ISNUMBER: help("ESTNUM", "cell", "cellule", "True when a cell holds a number", "Vrai si une cellule contient un nombre"),
  ROUND: help("ARRONDI", "number, digits", "nombre; décimales", "Rounds a number", "Arrondit un nombre"),
  ROUNDUP: help("ARRONDI.SUP", "number, digits", "nombre; décimales", "Rounds away from zero", "Arrondit en s’éloignant de zéro"),
  ROUNDDOWN: help("ARRONDI.INF", "number, digits", "nombre; décimales", "Rounds toward zero", "Arrondit vers zéro"),
  ABS: help("ABS", "number", "nombre", "The number without its sign", "Le nombre sans son signe"),
  MOD: help("MOD", "number, divisor", "nombre; diviseur", "What is left after a division", "Le reste d’une division"),
  INT: help("ENT", "number", "nombre", "Rounds down to a whole number", "Arrondit à l’entier inférieur"),
  SUMIF: help("SOMME.SI", "range, condition, sum range", "plage; condition; plage à additionner", "Adds what meets a condition", "Additionne ce qui remplit une condition"),
  AVERAGEIF: help("MOYENNE.SI", "range, condition, average range", "plage; condition; plage de la moyenne", "Averages what meets a condition", "La moyenne de ce qui remplit une condition"),
  COUNTIF: help("NB.SI", "range, condition", "plage; condition", "Counts what meets a condition", "Compte ce qui remplit une condition"),
  SUMIFS: help("SOMME.SI.ENS", "sum range, range, condition, …", "plage à additionner; plage; condition; …", "Adds what meets several conditions", "Additionne ce qui remplit plusieurs conditions"),
  AVERAGEIFS: help("MOYENNE.SI.ENS", "average range, range, condition, …", "plage de la moyenne; plage; condition; …", "Averages what meets several conditions", "La moyenne de ce qui remplit plusieurs conditions"),
  COUNTIFS: help("NB.SI.ENS", "range, condition, …", "plage; condition; …", "Counts what meets several conditions", "Compte ce qui remplit plusieurs conditions"),
  MINIFS: help("MIN.SI.ENS", "number range, range, condition, …", "plage de nombres; plage; condition; …", "The smallest number that meets conditions", "Le plus petit nombre qui remplit des conditions"),
  MAXIFS: help("MAX.SI.ENS", "number range, range, condition, …", "plage de nombres; plage; condition; …", "The largest number that meets conditions", "Le plus grand nombre qui remplit des conditions"),
  SUMPRODUCT: help("SOMMEPROD", "range, range, …", "plage; plage; …", "Multiplies ranges, then adds", "Multiplie des plages, puis additionne"),
  INDEX: help("INDEX", "range, row, column", "plage; ligne; colonne", "The value at a place in a range", "La valeur à un endroit d’une plage"),
  MATCH: help("EQUIV", "value, range, 0", "valeur; plage; 0", "The place of a value in a range", "La place d’une valeur dans une plage"),
  VLOOKUP: help("RECHERCHEV", "value, table, column, false", "valeur; tableau; colonne; faux", "Finds a line by its first column", "Trouve une ligne par sa première colonne"),
  CONCAT: help("CONCAT", "text, …", "texte; …", "Joins texts", "Réunit des textes"),
  CONCATENATE: help("CONCATENER", "text, …", "texte; …", "Joins texts", "Réunit des textes"),
  LEFT: help("GAUCHE", "text, length", "texte; longueur", "The first letters", "Les premières lettres"),
  RIGHT: help("DROITE", "text, length", "texte; longueur", "The last letters", "Les dernières lettres"),
  LEN: help("NBCAR", "text", "texte", "How many letters there are", "Combien il y a de lettres"),
  UPPER: help("MAJUSCULE", "text", "texte", "In capital letters", "En majuscules"),
  LOWER: help("MINUSCULE", "text", "texte", "In small letters", "En minuscules"),
  TRIM: help("SUPPRESPACE", "text", "texte", "Removes the extra spaces", "Retire les espaces en trop"),
  TODAY: help("AUJOURDHUI", "", "", "The date of today", "La date d’aujourd’hui"),
  DATE: help("DATE", "year, month, day", "année; mois; jour", "Makes a date", "Forme une date"),
  WEEKDAY: help("JOURSEM", "date, 2", "date; 2", "The day of the week, Monday is 1", "Le jour de la semaine, lundi est 1"),
  YEAR: help("ANNEE", "date", "date", "The year of a date", "L’année d’une date"),
  MONTH: help("MOIS", "date", "date", "The month of a date, 1 to 12", "Le mois d’une date, de 1 à 12"),
  DAY: help("JOUR", "date", "date", "The day of a date, 1 to 31", "Le jour d’une date, de 1 à 31"),
};

export interface FunctionHelp { name: string; args: string; line: string }

export const functionName = (name: string, locale: LocaleCode) => (locale === "fr" && HELP[name]?.fr) || name;

/** The functions whose name begins with these letters, in either language. */
export function functionsFor(token: string, locale: LocaleCode): FunctionHelp[] {
  return SUPPORTED_FUNCTIONS
    .filter((name) => name.startsWith(token) || (locale === "fr" && HELP[name]?.fr.startsWith(token)))
    .map((name) => ({ name: functionName(name, locale), args: HELP[name]?.args[locale] ?? "", line: HELP[name]?.line[locale] ?? "" }))
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, 8);
}
