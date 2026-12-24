import type { Recipe } from "../types.js";
import { ask } from "./ask.js";
import { docqa } from "./docqa.js";
import { email } from "./email.js";
import { letter } from "./letter.js";
import { rewrite } from "./rewrite.js";
import { sheet } from "./sheet.js";
import { slides } from "./slides.js";
import { summary } from "./summary.js";
import { translate } from "./translate.js";

/** One line to add a new kind of work. */
export const recipes: Recipe[] = [rewrite, email, translate, summary, docqa, letter, sheet, slides, ask];
