import { fail, type SetupField } from "./types.js";

/** The setup values after the person filled some. Refuses the ones that cannot be right. */
export function mergeSetup(fields: SetupField[], current: Record<string, string>, given: Record<string, string>): Record<string, string> {
  const next = { ...current };
  for (const [key, raw] of Object.entries(given)) {
    const field = fields.find((one) => one.key === key);
    if (!field || typeof raw !== "string") throw fail("bad_request", "This setup value is not known.", "Cette valeur de configuration est inconnue.");
    const value = raw.trim();
    // An empty box means « no change » when a value is needed: its content is never shown.
    if (value === "" && field.required) continue;
    if (value === "") delete next[key];
    else if (field.pattern.test(value)) next[key] = value;
    else {
      throw fail(
        "bad_request",
        `“${field.label.en}” does not look right. Copy it again.`,
        `«\u202f${field.label.fr}\u202f» ne semble pas correct. Copiez-le de nouveau.`,
      );
    }
  }
  return next;
}
