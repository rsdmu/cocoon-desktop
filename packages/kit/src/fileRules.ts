/** Which files a drop zone takes. */
export type Refused = { file: File; because: "type" | "count" };

const rulesOf = (accept: string) => accept.split(",").map((rule) => rule.trim().toLowerCase()).filter(Boolean);

/** `accept` as the browser reads it: `.pdf`, `image/*`, `application/pdf`. Empty: every type. */
export function isAccepted(file: Pick<File, "name" | "type">, accept: string): boolean {
  const rules = rulesOf(accept);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.some((rule) => {
    if (rule.startsWith(".")) return name.endsWith(rule);
    if (rule === "*/*") return true;
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

/** A window for files can be told to show all of them, and a drop asks nothing: both are sorted here. */
export function sortFiles(files: readonly File[], accept: string, multiple: boolean): { taken: File[]; refused: Refused[] } {
  const taken: File[] = [];
  const refused: Refused[] = [];
  for (const file of files) {
    if (!isAccepted(file, accept)) refused.push({ file, because: "type" });
    else if (!multiple && taken.length) refused.push({ file, because: "count" });
    else taken.push(file);
  }
  return { taken, refused };
}

/** « PDF, DOCX » when every rule is an ending; else nothing, a person does not read « application/pdf ». */
export function namedTypes(accept: string): string {
  const rules = rulesOf(accept);
  return rules.every((rule) => rule.startsWith(".")) ? rules.map((rule) => rule.slice(1).toUpperCase()).join(", ") : "";
}
