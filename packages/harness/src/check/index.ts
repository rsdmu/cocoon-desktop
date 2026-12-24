import type { Brief, ChecksPort, EvidencePort, Finding } from "../types.js";
import { typography } from "./typography.js";
import { stripLeftovers } from "./leftover.js";
import { formChecks } from "./form.js";
import { truthChecks } from "./truth.js";
import { meaningChecks } from "./meaning.js";
import { settle } from "./settle.js";

/** What reads facts, sentences and language: given by the evidence part, never made twice. */
export type Reader = Pick<EvidencePort, "facts" | "detect" | "sentences" | "terms">;

export function createChecks(evidence: Reader): ChecksPort {
  const checks = [...formChecks(evidence), ...truthChecks(evidence), ...meaningChecks(evidence)];
  const polish = (draft: string, brief: Brief): string => typography(stripLeftovers(draft, brief), brief.task.out);
  const verify = (draft: string, brief: Brief): Finding[] => {
    const found = checks.filter((c) => c.kinds === "all" || c.kinds.includes(brief.task.kind)).flatMap((c) => c.run(draft, brief));
    const rank = { critical: 0, major: 1, minor: 2 };
    return found.sort((a, b) => rank[a.severity] - rank[b.severity]);
  };
  return { polish, verify, settle: (draft, brief, finish, tools) => settle(draft, brief, finish, tools, { polish, verify, reader: evidence }) };
}
