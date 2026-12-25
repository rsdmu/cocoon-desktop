/** Without accents, with straight apostrophes and plain spaces. */
export const unaccented = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/[\u00a0\u202f]/g, " ");

/** The same in lower case: what every pattern of this folder reads. */
export const fold = (text: string): string => unaccented(text).toLowerCase();

export const countWords = (text: string): number => (text.match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu) ?? []).length;

const POLITE = /^(?:(?:please|ok|okay|hi|hello|bonjour|cocoon|now|then|so|actually|and|et|alors|maintenant|en fait|finalement|merci de|svp|s'il (?:te|vous) plait|(?:can|could|would|will) you|(?:peux|pourrais)[- ]tu|(?:pouvez|pourriez)[- ]vous|i (?:want|need|would like)(?: you)? to|i'd like(?: you)? to|je (?:veux|voudrais|souhaite)|j'aimerais|tu peux|vous pouvez)(?=[\s,:.!]|$)[\s,:.!]*)+/;

/** The request folded, without its politeness: « Peux-tu traduire… » reads « traduire… ». */
export const plain = (text: string): string => fold(text).trim().replace(POLITE, "").trim();

/** A verb that asks for something, at the start of a clause. */
export const ORDER = /^(?:make|write|draft|compose|create|prepare|add|include|keep|retain|give|use|put|name|cite|list|ask|tell|say|mention|explain|compare|calculate|group|focus|show|point|break|remove|leave|omit|hide|avoid|do not|don't|never|end|start|open|begin|sign|suggest|distinguish|translate|rewrite|shorten|simplify|correct|fix|summari[sz]e|condense|change|replace|let|thank|reconcile|turn|(?:en |y )?fai(?:s|re|tes)|ecri\w*|redige\w*|prepare\w*|ajoute\w*|inclu\w*|garde\w*|conserve\w*|donne\w*|utilise\w*|met(?:s|tez|tre)\b|nomme\w*|cite\w*|demande\w*|dis\b|dites|mentionne\w*|explique\w*|compare\w*|calcule\w*|indique\w*|regroupe\w*|souligne\w*|montre\w*|appuie\w*|retire\w*|enleve\w*|supprime\w*|evite\w*|ne\b|n'|termine\w*|commence\w*|signe\w*|remercie\w*|suggere\w*|propose\w*|tradui\w*|reformul\w*|refais|arrange\w*|adouci\w*|transforme\w*|aide\w*|smooth|merge|unpack|help|pull|raccourci\w*|simplifi\w*|corrige\w*|resume\w*|change\w*|remplace\w*)/;
