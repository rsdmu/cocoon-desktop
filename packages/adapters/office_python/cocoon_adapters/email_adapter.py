"""Local email work: drafts, summaries, replies and .eml files. Nothing here can send."""

from __future__ import annotations

import email
import mimetypes
import re
from email.message import EmailMessage
from email.policy import default as default_email_policy
from email.utils import formatdate, make_msgid
from pathlib import Path
from typing import Any

from cocoon_policy.paths import PathPolicy
from cocoon_policy.revisions import RecoverableFileStore
from cocoon_policy.untrusted import UntrustedDataGuard

_ACTION_CUE_RE = re.compile(
    r"\b(please|merci de|veuillez|action|deadline|échéance|by\s+\w+|avant\s+le|confirm|confirmer|send|envoyer|approve|approuver)\b",
    re.IGNORECASE,
)


def _normalize_addresses(addresses: list[str] | str | None) -> list[str]:
    if addresses is None:
        return []
    if isinstance(addresses, str):
        items = [part.strip() for part in addresses.split(",")]
    else:
        items = [str(part).strip() for part in addresses]
    return [addr for addr in items if addr]


def _default_greeting_closing(locale: str, tone: str) -> tuple[str, str]:
    is_fr = locale.lower().startswith("fr")
    if tone == "formal":
        return (
            ("Bonjour,", "Cordialement,") if is_fr else ("Hello,", "Sincerely,")
        )
    if tone == "warm":
        return (
            ("Bonjour,", "Bien cordialement,") if is_fr else ("Hi,", "Warm regards,")
        )
    return (("Bonjour,", "Merci,") if is_fr else ("Hello,", "Best regards,"))


def email_draft(
    *,
    to: list[str] | str,
    subject: str,
    body: str,
    cc: list[str] | str | None = None,
    bcc: list[str] | str | None = None,
    sender: str = "user@local.cocoon",
    locale: str = "en",
    tone: str = "professional",
    in_reply_to: str | None = None,
    references: str | None = None,
    attachments: list[str] | None = None,
) -> dict[str, Any]:
    """Compose a structured offline email draft ready for preview or `.eml` export."""
    to_list = _normalize_addresses(to)
    cc_list = _normalize_addresses(cc)
    bcc_list = _normalize_addresses(bcc)
    cleaned_body = body.strip()
    greeting, closing = _default_greeting_closing(locale, tone)

    low_body = cleaned_body.lower()
    if cleaned_body and not low_body.startswith(("hello", "hi", "dear", "bonjour", "madame", "monsieur")):
        cleaned_body = f"{greeting}\n\n{cleaned_body}"
    if cleaned_body and not any(
        sig in low_body[-120:]
        for sig in ("regards", "sincerely", "thanks", "thank you", "cordialement", "merci")
    ):
        cleaned_body = f"{cleaned_body}\n\n{closing}"

    return {
        "from": sender,
        "to": to_list,
        "cc": cc_list,
        "bcc": bcc_list,
        "subject": subject.strip(),
        "body": cleaned_body,
        "locale": locale,
        "tone": tone,
        "inReplyTo": in_reply_to,
        "references": references,
        "attachments": list(attachments or []),
    }


def email_rewrite(
    draft_or_text: dict[str, Any] | str,
    *,
    tone: str = "concise",
    locale: str = "en",
    instructions: str = "",
) -> dict[str, Any]:
    """Deterministically polish or condense an email locally without network access."""
    if isinstance(draft_or_text, dict):
        base = dict(draft_or_text)
        raw_body = str(base.get("body", ""))
    else:
        base = {"to": [], "cc": [], "bcc": [], "subject": "", "from": "user@local.cocoon"}
        raw_body = str(draft_or_text)

    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw_body.strip()) if p.strip()]
    sentences = [
        s.strip()
        for para in paragraphs
        for s in re.split(r"(?<=[.!?])\s+", para)
        if s.strip()
    ]

    mode = tone.lower().strip()
    greeting, closing = _default_greeting_closing(locale, mode)
    if mode == "concise":
        # Remove common filler phrases while keeping facts, dates, and numbers intact.
        condensed: list[str] = []
        for s in sentences:
            cleaned = re.sub(
                r"\b(just wanted to|I am writing to let you know that|please note that|pour votre information,?\s*)\b",
                "",
                s,
                flags=re.IGNORECASE,
            ).strip()
            cleaned = re.sub(r"\s{2,}", " ", cleaned)
            if cleaned:
                condensed.append(cleaned[0].upper() + cleaned[1:] if len(cleaned) > 1 else cleaned)
        rewritten_body = "\n\n".join(condensed) if condensed else raw_body.strip()
    elif mode == "bullet_summary":
        bullets = "\n".join(f"- {s}" for s in sentences)
        rewritten_body = f"{greeting}\n\n{bullets}\n\n{closing}"
    else:
        core = "\n\n".join(paragraphs) if paragraphs else raw_body.strip()
        if not core.lower().startswith(("hello", "hi", "dear", "bonjour")):
            core = f"{greeting}\n\n{core}"
        if not any(sig in core.lower()[-100:] for sig in ("regards", "sincerely", "cordialement", "merci")):
            core = f"{core}\n\n{closing}"
        rewritten_body = core

    result = dict(base)
    result["body"] = rewritten_body
    result["tone"] = mode
    result["locale"] = locale
    result["rewriteNotes"] = instructions.strip() or f"Rewritten locally in {mode} style."
    return result


def _parse_email_input(raw_email: str | bytes) -> tuple[dict[str, str], str]:
    raw_bytes = raw_email.encode("utf-8") if isinstance(raw_email, str) else raw_email
    msg = email.message_from_bytes(raw_bytes, policy=default_email_policy)
    headers = {
        "from": str(msg.get("From", "")).strip(),
        "to": str(msg.get("To", "")).strip(),
        "cc": str(msg.get("Cc", "")).strip(),
        "subject": str(msg.get("Subject", "")).strip(),
        "date": str(msg.get("Date", "")).strip(),
        "messageId": str(msg.get("Message-ID", "")).strip(),
    }
    if msg.is_multipart():
        parts: list[str] = []
        for part in msg.walk():
            if part.get_content_type() == "text/plain" and not part.get_filename():
                parts.append(part.get_content())
        body = "\n".join(parts).strip()
    else:
        payload = msg.get_content() if hasattr(msg, "get_content") else str(msg.get_payload())
        body = str(payload).strip()

    # If the input was plain text without RFC 5322 headers, preserve full text as body.
    if not any(headers.values()):
        body = raw_bytes.decode("utf-8", errors="replace").strip()
    return headers, body


def email_summarize(
    raw_email_or_thread: str | bytes,
    *,
    locale: str = "en",
    source_path: str = "email_input",
) -> dict[str, Any]:
    """Summarize an email or thread offline and quarantine untrusted body text."""
    headers, body = _parse_email_input(raw_email_or_thread)
    lines = [ln.strip() for ln in body.splitlines() if ln.strip() and not ln.strip().startswith(">")]
    sentences = [
        s.strip()
        for ln in lines
        for s in re.split(r"(?<=[.!?])\s+", ln)
        if s.strip()
    ]
    key_points = sentences[:4]
    action_items = [s for s in sentences if _ACTION_CUE_RE.search(s)][:5]
    questions = [s for s in sentences if s.endswith("?")][:5]
    injection_signals = UntrustedDataGuard.detect_injection_signals(body)
    wrapped = UntrustedDataGuard.wrap_untrusted_document(
        body,
        source_path=source_path,
        file_type="email",
    )

    is_fr = locale.lower().startswith("fr")
    header_label = f"Objet : {headers['subject']}" if is_fr else f"Subject: {headers['subject']}"
    summary_text = (
        f"{header_label}\n" if headers["subject"] else ""
    ) + " ".join(key_points[:3])

    return {
        "headers": headers,
        "summary": summary_text.strip(),
        "keyPoints": key_points,
        "actionItems": action_items,
        "questions": questions,
        "injectionSignals": injection_signals,
        "wrappedUntrustedBody": wrapped,
    }


def email_prepare_reply(
    original_email: str | bytes,
    *,
    reply_points: list[str] | str,
    sender: str = "user@local.cocoon",
    locale: str = "en",
    tone: str = "professional",
) -> dict[str, Any]:
    """Prepare a local reply draft referencing headers from an original email."""
    headers, original_body = _parse_email_input(original_email)
    orig_subject = headers["subject"] or ("Suivi" if locale.startswith("fr") else "Follow-up")
    reply_subject = (
        orig_subject if orig_subject.lower().startswith("re:") else f"Re: {orig_subject}"
    )
    points_text = (
        reply_points.strip()
        if isinstance(reply_points, str)
        else "\n".join(f"- {p.strip()}" for p in reply_points if p.strip())
    )
    recipient = headers["from"] or "recipient@example.invalid"
    draft = email_draft(
        to=[recipient],
        subject=reply_subject,
        body=points_text,
        sender=sender,
        locale=locale,
        tone=tone,
        in_reply_to=headers["messageId"] or None,
        references=headers["messageId"] or None,
    )
    draft["quotedOriginal"] = UntrustedDataGuard.wrap_untrusted_document(
        original_body,
        source_path=headers["messageId"] or "original_email",
        file_type="email_quote",
    )
    return draft


def build_rfc5322_bytes(draft: dict[str, Any], *, policy: PathPolicy | None = None) -> bytes:
    """Serialize a draft into standard RFC 5322 `.eml` bytes."""
    msg = EmailMessage()
    msg["From"] = str(draft.get("from", "user@local.cocoon"))
    to_list = _normalize_addresses(draft.get("to"))
    cc_list = _normalize_addresses(draft.get("cc"))
    if to_list:
        msg["To"] = ", ".join(to_list)
    if cc_list:
        msg["Cc"] = ", ".join(cc_list)
    msg["Subject"] = str(draft.get("subject", ""))
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="local.cocoon")
    if draft.get("inReplyTo"):
        msg["In-Reply-To"] = str(draft["inReplyTo"])
    if draft.get("references"):
        msg["References"] = str(draft["references"])
    msg.set_content(str(draft.get("body", "")), charset="utf-8")

    for attachment in draft.get("attachments") or []:
        if policy is None:
            raise ValueError("PathPolicy is required to attach local files to an .eml export.")
        att_path = policy.resolve_and_check(attachment, write=False)
        mime_type, _ = mimetypes.guess_type(str(att_path))
        maintype, subtype = (mime_type.split("/", 1) if mime_type else ("application", "octet-stream"))
        msg.add_attachment(
            att_path.read_bytes(),
            maintype=maintype,
            subtype=subtype,
            filename=att_path.name,
        )

    return msg.as_bytes()


def email_export_eml(
    draft: dict[str, Any],
    output_path: str | Path,
    *,
    policy: PathPolicy,
    store: RecoverableFileStore,
    expected_sha256: str | None = None,
) -> dict[str, Any]:
    """Export an offline RFC 5322 `.eml` file strictly through `RecoverableFileStore`."""
    eml_bytes = build_rfc5322_bytes(draft, policy=policy)
    receipt = store.write_bytes(
        output_path,
        eml_bytes,
        summary=f"Exported email draft (.eml): {draft.get('subject', '(no subject)')[:60]}",
        expected_sha256=expected_sha256,
    )
    return {
        "receipt": receipt.to_dict(),
        "emlPath": receipt.target_path,
        "byteCount": len(eml_bytes),
    }
