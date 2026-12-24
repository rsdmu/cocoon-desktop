import type { Approval, LocaleCode } from "@cocoon/shared";
import type { GatewayError } from "../ports.js";
import { checkApproval, parsePayload, type Outgoing } from "./approval.js";
import { LostAnswer } from "./http.js";
import { fail, type ActInput, type Call, type Provider } from "./types.js";

/** The one way out of this computer: one approval, one request, no second try. */
export function createSending(input: {
  provider: Provider;
  /** Throws when the connection is off, read only, or this act is turned off. */
  assertAllowed: (action: ActInput["action"]) => void;
  /** Tokens first: renewing them may take a while or fail, before anything is spent. */
  prepare: () => Promise<unknown>;
  call: (options: { once: true }) => Call;
  approval: (id: string) => Approval | null;
  locale: () => LocaleCode;
}): (act: ActInput) => Promise<{ resultText: string }> {
  const { provider } = input;
  /** A yes serves once, even when what followed failed. */
  const used = new Set<string>();

  return async ({ approvalId, action, payload }) => {
    const out = parsePayload(action, payload);
    const check = (): void => {
      input.assertAllowed(action);
      checkApproval(input.approval(approvalId), used.has(approvalId), provider.id, out);
    };
    check();
    await input.prepare();
    // The person may have changed something meanwhile.
    check();
    used.add(approvalId);
    try {
      const call = input.call({ once: true });
      await (out.action === "send_email" ? provider.sendMail(call, out.mail) : provider.uploadFile(call, out.file));
    } catch (error) {
      throw error instanceof LostAnswer ? notKnown(out, provider.name) : error;
    }
    return { resultText: done(out, provider.name)[input.locale()] };
  };
}

function done(out: Outgoing, name: string): Record<LocaleCode, string> {
  if (out.action === "upload_file") {
    return { en: `“${out.file.name}” was added to ${name}.`, fr: `«\u202f${out.file.name}\u202f» a été ajouté dans ${name}.` };
  }
  const people = [...out.mail.to, ...out.mail.cc, ...out.mail.bcc].join(", ");
  return { en: `Email sent to ${people}.`, fr: `Courriel envoyé à ${people}.` };
}

function notKnown(out: Outgoing, name: string): GatewayError {
  return out.action === "send_email"
    ? fail(
        "offline",
        `${name} did not answer. It is not known if the email was sent. Look in your sent emails before you try again.`,
        `${name} n’a pas répondu. On ne sait pas si le courriel est parti. Regardez dans vos courriels envoyés avant de réessayer.`,
      )
    : fail(
        "offline",
        `${name} did not answer. It is not known if the file was added. Look in your files before you try again.`,
        `${name} n’a pas répondu. On ne sait pas si le fichier a été ajouté. Regardez dans vos fichiers avant de réessayer.`,
      );
}
